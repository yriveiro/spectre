import { AbsolutePath } from "@opencode/schema/schema";
import { Duration, Effect } from "effect";
import { Process } from "#tools/process";
import { BrainService } from "../../brain";
import type { EvidenceSource } from "../contract";
import { firstLine } from "../diff/read";
import { diagnostic, fail, type Outcome, primaryMessage, succeed } from "../problem";
import { render as renderMarkdown } from "../render/markdown";

export type EvidenceTable = {
  kind: "table";
  columns: ReadonlyArray<string>;
  rows: ReadonlyArray<ReadonlyArray<string>>;
  note: string;
};

export type EvidenceProse = {
  kind: "prose";
  html: string;
  warnings: ReadonlyArray<string>;
};

export type ResolvedEvidence = EvidenceTable | EvidenceProse;

const attrOf = (tag: string, name: string): string =>
  new RegExp(`\\b${name}="([^"]*)"`).exec(tag)?.[1] ?? "";

const messageOf = (cause: unknown): string =>
  cause instanceof Error ? cause.message : String(cause);

const runRipwireXml = Effect.fn("spectre.canvas.board.ripwire")(function* (
  project: string,
  args: ReadonlyArray<string>,
) {
  const bin = Bun.env.SPECTRE_RIPWIRE ?? Bun.which("ripwire");
  if (!bin)
    return fail(diagnostic("canvas/board-ripwire", "ripwire is not installed or not on PATH"));
  const process = yield* Process;
  const ran = yield* Effect.result(
    process.run({ command: bin, args: [project, ...args, "--legend=compact"], cwd: project }).pipe(
      Effect.timeoutOrElse({
        duration: Duration.seconds(15),
        orElse: () => Effect.succeed(undefined),
      }),
    ),
  );
  if (ran._tag === "Failure")
    return fail(
      diagnostic("canvas/board-ripwire", `ripwire could not start: ${ran.failure.message}`),
    );
  if (ran.success === undefined)
    return fail(diagnostic("canvas/board-ripwire", "ripwire timed out after 15s"));
  if (ran.success.code !== 0 && ran.success.code !== 2)
    return fail(
      diagnostic(
        "canvas/board-ripwire",
        `ripwire exited ${ran.success.code}: ${firstLine(ran.success.err, ran.success.code)}`,
      ),
    );
  return succeed({ out: ran.success.out });
});

const resolveBrain = Effect.fn("spectre.canvas.board.brainEvidence")(function* (
  project: string,
  note: string | undefined,
) {
  const trees = yield* BrainService;
  const loadedResult = yield* Effect.result(trees.held(AbsolutePath.make(project)));
  if (loadedResult._tag === "Failure")
    return fail(diagnostic("canvas/board-evidence", messageOf(loadedResult.failure)));
  const loaded = loadedResult.success;
  const rows = loaded.claims
    .slice(0, 25)
    .map((claim) => [claim.kind, claim.claim, claim.subject.join(", "), claim.id.slice(0, 8)]);
  const resolvedNote =
    note ??
    `${loaded.claims.length} active claims and ${loaded.edges.length} live synapses in .spectre/brain`;
  return succeed({
    kind: "table" as const,
    columns: ["Kind", "Claim", "Subjects", "ID"],
    rows,
    note: resolvedNote,
  });
});

const resolveGoal = Effect.fn("spectre.canvas.board.goalEvidence")(function* (
  project: string,
  heading: string,
) {
  const file = Bun.file(`${project}/.spectre/run.md`);
  const present = yield* Effect.result(
    Effect.tryPromise({ try: () => file.exists(), catch: (cause) => cause }),
  );
  if (present._tag === "Failure") {
    return fail(
      diagnostic(
        "canvas/board-goal",
        `Evidence section "${heading}" could not check the goal ledger: ${messageOf(present.failure)}`,
      ),
    );
  }
  let text = "No `.spectre/run.md` ledger found in this worktree.";
  if (present.success) {
    const read = yield* Effect.result(
      Effect.tryPromise({ try: () => file.text(), catch: (cause) => cause }),
    );
    if (read._tag === "Failure") {
      return fail(
        diagnostic(
          "canvas/board-goal",
          `Evidence section "${heading}" could not read the goal ledger: ${messageOf(read.failure)}`,
        ),
      );
    }
    text = read.success;
  }
  const rendered = renderMarkdown(text);
  if (!rendered.ok) return fail(diagnostic("canvas/board-goal", rendered.problem));
  return succeed({
    kind: "prose" as const,
    html: rendered.value.html,
    warnings: rendered.value.warnings,
  });
});

const resolveHotspots = Effect.fn("spectre.canvas.board.hotspots")(function* (
  project: string,
  heading: string,
  note: string | undefined,
  limit: number,
) {
  const xml = yield* runRipwireXml(project, ["--hotspots", `--limit=${limit}`]);
  if (xml._tag === "Failure") {
    return fail(
      diagnostic(
        "canvas/board-ripwire",
        `Evidence section "${heading}" could not run ripwire --hotspots: ${primaryMessage(xml.failure)}`,
      ),
    );
  }
  const rows = [...xml.success.out.matchAll(/<f\b[^>]*>/g)].map((m) => [
    attrOf(m[0], "p"),
    attrOf(m[0], "churn"),
    attrOf(m[0], "ccx"),
    attrOf(m[0], "score"),
    attrOf(m[0], "top"),
  ]);
  return succeed({
    kind: "table" as const,
    columns: ["File", "Churn", "Cognitive Cx", "Score", "Top Symbol"],
    rows,
    note: note ?? "Measured locally by ripwire --hotspots (churn × cognitive complexity)",
  });
});

const resolveImpact = Effect.fn("spectre.canvas.board.impact")(function* (
  project: string,
  heading: string,
  note: string | undefined,
  limit: number,
  rawTarget: string,
) {
  const target = rawTarget.trim();
  if (target === "") {
    return fail(
      diagnostic(
        "canvas/board-evidence",
        `Evidence section "${heading}" uses source "ripwire-impact" and requires a symbol name in \`target\``,
      ),
    );
  }
  const xml = yield* runRipwireXml(project, [`--impact=${target}`, `--limit=${limit}`]);
  if (xml._tag === "Failure") {
    return fail(
      diagnostic(
        "canvas/board-ripwire",
        `Evidence section "${heading}" could not run ripwire --impact=${target}: ${primaryMessage(xml.failure)}`,
      ),
    );
  }
  const rows = [...xml.success.out.matchAll(/<s\b[^>]*>/g)].map((m) => [
    attrOf(m[0], "n"),
    attrOf(m[0], "t"),
    attrOf(m[0], "p"),
    attrOf(m[0], "d") || "1",
  ]);
  return succeed({
    kind: "table" as const,
    columns: ["Caller Symbol", "Kind", "Location", "Depth"],
    rows,
    note: note ?? `Transitive blast radius of ${target} measured by ripwire --impact`,
  });
});

const resolveDelta = Effect.fn("spectre.canvas.board.delta")(function* (
  project: string,
  heading: string,
  note: string | undefined,
  limit: number,
) {
  const xml = yield* runRipwireXml(project, ["--quality-delta"]);
  if (xml._tag === "Failure") {
    return fail(
      diagnostic(
        "canvas/board-ripwire",
        `Evidence section "${heading}" could not run ripwire --quality-delta: ${primaryMessage(xml.failure)}`,
      ),
    );
  }
  const rows = [...xml.success.out.matchAll(/<r\b[^>]*>/g)]
    .slice(0, limit)
    .map((m) => [
      attrOf(m[0], "kind"),
      attrOf(m[0], "sym") || attrOf(m[0], "members"),
      attrOf(m[0], "was"),
      attrOf(m[0], "now"),
      attrOf(m[0], "origin"),
      attrOf(m[0], "p"),
    ]);
  return succeed({
    kind: "table" as const,
    columns: ["Kind", "Symbol", "Was", "Now", "Origin", "Location"],
    rows,
    note: note ?? "Measured locally by ripwire --quality-delta",
  });
});

export const resolveEvidence: (
  project: string,
  heading: string,
  source: EvidenceSource,
  note?: string,
) => Effect.Effect<Outcome<ResolvedEvidence>, never, Process | BrainService> = Effect.fn(
  "spectre.canvas.board.evidence",
)(function* (project: string, heading: string, source: EvidenceSource, note?: string) {
  if (source.kind === "brain") return yield* resolveBrain(project, note);
  if (source.kind === "goal") return yield* resolveGoal(project, heading);
  const limit = Math.max(1, Math.min(50, source.limit ?? 10));
  if (source.report === "hotspots") return yield* resolveHotspots(project, heading, note, limit);
  if (source.report === "impact")
    return yield* resolveImpact(project, heading, note, limit, source.target);
  return yield* resolveDelta(project, heading, note, limit);
});
