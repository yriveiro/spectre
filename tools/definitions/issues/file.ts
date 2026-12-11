import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { Effect } from "effect";
import type { Fields, FileOutput, Finding } from "./fields";
import { resolveRepo } from "./repo";
import { answered, spawn, why } from "./spawn";

const SESSION = /\bses_[A-Za-z0-9]+/g;
const POSIX_HOME = /(^|[\s"'`(<])(?:\/Users|\/home)\/[^/\s"'`<>]+(?:\/[^\s"'`<>]*)?/g;
const WINDOWS_HOME = /\b[A-Za-z]:\\Users\\[^\s"'`<>]+/g;

/** Session IDs and absolute home paths stay local; a public issue carries neither. */
export const sanitize = (text: string): string =>
  text
    .replace(SESSION, "ses_…")
    .replace(POSIX_HOME, "$1[REDACTED_PATH]")
    .replace(WINDOWS_HOME, "[REDACTED_PATH]");

export const fingerprint = (key: string): string =>
  new Bun.CryptoHasher("sha256").update(key.trim().toLowerCase()).digest("hex").slice(0, 16);

const markerFor = (source: string): RegExp =>
  new RegExp(`<!--\\s*${source}-key:\\s*([0-9a-f]{16})\\s*-->`, "g");

const sourceLabel = (source: string) => ({
  name: source,
  color: "6f42c1",
  description:
    source === "nocturna"
      ? "Finding from the rolling Nocturna session audit."
      : `Finding from the ${source} agent.`,
});

const severityLabels = [
  {
    name: "severity:high",
    color: "b60205",
    description: "A rule is dropped, the host contract is wrong, or measured repeated waste.",
  },
  {
    name: "severity:medium",
    color: "fbca04",
    description: "Recurring waste with a concrete fix.",
  },
] as const;

const TITLE_MAX = 72;

export const titleFor = (finding: Finding): string => {
  const source = finding.source ?? "nocturna";
  const prefix = `[${source}] `;
  const body = finding.title.replace(/^\[[a-z][a-z0-9-]*\]\s*/i, "").trim();
  const clean = sanitize(body === "" ? "Untitled finding" : body);
  const room = TITLE_MAX - prefix.length;
  return `${prefix}${clean.length > room ? `${clean.slice(0, room - 1).trimEnd()}…` : clean}`;
};

export const labelsFor = (finding: Finding): ReadonlyArray<string> => [
  finding.source ?? "nocturna",
  `severity:${finding.severity}`,
];

const section = (heading: string, text: string): string => `## ${heading}\n\n${sanitize(text)}\n`;

export const bodyFor = (finding: Finding, hash: string, runAt: string): string => {
  const source = finding.source ?? "nocturna";
  const evidence = (finding.evidence ?? [])
    .filter((line) => line.trim() !== "")
    .map((line) => `- ${sanitize(line.trim())}`)
    .join("\n");
  const attribution =
    source === "nocturna" ? "the Nocturna audit automation" : `the ${source} agent`;
  return [
    section("Symptom", finding.symptom),
    ...(finding.required === undefined ? [] : [section("Required contract", finding.required)]),
    section("Root cause", finding.rootCause),
    section("Proposed fix", finding.fix),
    ...(finding.proof === undefined ? [] : [section("Proof", finding.proof)]),
    ...(evidence === "" ? [] : [`## Evidence\n\n${evidence}\n`]),
    `---\n<sub>Filed by ${attribution} on ${runAt}.</sub>\n`,
    `<!-- ${source}-key: ${hash} -->\n`,
  ].join("\n");
};

type Created = { readonly key: string; readonly number: number; readonly url: string };
type Skipped = {
  readonly key: string;
  readonly reason: "exists-open" | "exists-closed" | "duplicate" | "cap";
};
type Rendered = {
  readonly key: string;
  readonly title: string;
  readonly labels: ReadonlyArray<string>;
  readonly body: string;
};
type Existing = Map<string, { readonly state: string }>;

const ensureLabels = Effect.fn("spectre.issues.file.ensureLabels")(function* (
  cwd: string,
  repo: string,
  source: string,
) {
  const listed = yield* spawn(cwd, "gh", [
    "label",
    "list",
    "--repo",
    repo,
    "--limit",
    "500",
    "--json",
    "name",
  ]);
  if (!answered(listed)) return `\`gh label list\` failed: ${why(listed)}`;

  let rows: unknown;
  try {
    rows = JSON.parse(listed.out);
  } catch {
    return "`gh label list` returned output that is not JSON";
  }
  if (!Array.isArray(rows)) return "`gh label list` returned JSON that is not a list";

  const names = new Set(
    rows.flatMap((row) => {
      if (row === null || typeof row !== "object" || !("name" in row)) return [];
      return typeof row.name === "string" ? [row.name] : [];
    }),
  );

  for (const label of [sourceLabel(source), ...severityLabels]) {
    if (names.has(label.name)) continue;
    const made = yield* spawn(cwd, "gh", [
      "label",
      "create",
      label.name,
      "--repo",
      repo,
      "--color",
      label.color,
      "--description",
      label.description,
    ]);
    if (!answered(made)) {
      if (/already[_ ]exists/i.test(made.err)) continue;
      return `\`gh label create ${label.name}\` failed: ${why(made)}`;
    }
  }

  return undefined;
});

const parseExisting = (rows: unknown, source = "nocturna"): Existing | string => {
  if (!Array.isArray(rows)) return "`gh issue list` returned JSON that is not a list";

  const found: Existing = new Map();
  for (const row of rows) {
    if (row === null || typeof row !== "object") continue;
    if (typeof row.body !== "string") continue;
    const state = typeof row.state === "string" ? row.state : "";
    for (const match of row.body.matchAll(markerFor(source))) {
      const hash = match[1];
      if (hash !== undefined) found.set(hash, { state });
    }
  }
  return found;
};

const listExisting = Effect.fn("spectre.issues.file.listExisting")(function* (
  cwd: string,
  repo: string,
  source: string,
) {
  const listed = yield* spawn(cwd, "gh", [
    "issue",
    "list",
    "--repo",
    repo,
    "--state",
    "all",
    "--label",
    source,
    "--limit",
    "500",
    "--json",
    "state,body",
  ]);
  if (!answered(listed)) return `\`gh issue list\` failed: ${why(listed)}`;

  try {
    return parseExisting(JSON.parse(listed.out), source);
  } catch {
    return "`gh issue list` returned output that is not JSON";
  }
});

export const MAX_ISSUES = 5;

const artifactRoot = (home: string | undefined, source: string): string | undefined => {
  const base = home ?? Bun.env.HOME ?? Bun.env.USERPROFILE;
  if (base === undefined || base === "") return undefined;
  return join(base, ".local", "share", "spectre", source, "findings");
};

const writeArtifact = Effect.fn("spectre.issues.file.artifact")(function* (
  repo: string,
  cwd: string,
  runAt: string,
  findings: ReadonlyArray<Finding>,
  source: string,
  home: string | undefined,
) {
  const directory = artifactRoot(home, source);
  if (directory === undefined)
    return {
      problems: `HOME is not set, so the ${source} findings artifact was not written.`,
    };

  const written = yield* Effect.result(
    Effect.tryPromise({
      try: async () => {
        await mkdir(directory, { recursive: true });
        const artifact = join(directory, `${runAt.replaceAll(":", "-")}.json`);
        await Bun.write(artifact, JSON.stringify({ repo, cwd, runAt, findings }, null, 2));
        return artifact;
      },
      catch: (cause) => cause,
    }),
  );
  if (written._tag === "Failure") {
    const cause = written.failure;
    return {
      problems: `The ${source} findings artifact was not written: ${cause instanceof Error ? cause.message : String(cause)}`,
    };
  }
  return { artifact: written.success };
});

const createOne = Effect.fn("spectre.issues.file.createOne")(function* (
  cwd: string,
  repo: string,
  finding: Finding,
  hash: string,
  runAt: string,
  source: string,
  action: "file" | "dry-run",
) {
  const rendered = { ...finding, source };
  const title = titleFor(rendered);
  const labels = labelsFor(rendered);
  const body = bodyFor(rendered, hash, runAt);

  if (action === "dry-run")
    return { kind: "rendered" as const, value: { key: finding.key, title, labels, body } };

  const made = yield* spawn(cwd, "gh", [
    "issue",
    "create",
    "--repo",
    repo,
    "--title",
    title,
    "--body",
    body,
    ...labels.flatMap((label) => ["--label", label]),
  ]);
  if (!answered(made))
    return {
      kind: "failed" as const,
      problems: `\`gh issue create\` failed for ${finding.key}: ${why(made)}`,
    };

  const url = made.out.match(/https:\/\/\S+/)?.[0];
  const number = url?.match(/\/issues\/(\d+)/)?.[1];
  if (url === undefined || number === undefined)
    return {
      kind: "failed" as const,
      problems: `\`gh issue create\` reported success without an issue URL for ${finding.key}`,
    };

  return { kind: "created" as const, value: { key: finding.key, number: Number(number), url } };
});

const prior = (existing: Existing, hash: string): Skipped["reason"] | undefined => {
  const found = existing.get(hash);
  if (found === undefined) return undefined;
  return found.state === "CLOSED" ? "exists-closed" : "exists-open";
};

export type Options = {
  readonly home?: string;
  readonly now?: Date;
};

export type Filed =
  | { readonly ok: true; readonly output: FileOutput }
  | { readonly ok: false; readonly problems: string };

const failure = (problems: string, created: ReadonlyArray<Created>): Filed => {
  const urls = created.map((one) => one.url).join(", ");
  return {
    ok: false as const,
    problems: `${problems}${urls === "" ? "" : ` Created before the failure: ${urls}.`}`,
  };
};

type Start =
  | {
      readonly ok: true;
      readonly runAt: string;
      readonly action: "file" | "dry-run";
      readonly source: string;
      readonly findings: ReadonlyArray<Finding>;
    }
  | { readonly ok: false; readonly problems: string };

const startOf = (input: Fields, options: Options): Start => {
  const runAt = (options.now ?? new Date()).toISOString();
  const action: "file" | "dry-run" = input.action === "dry-run" ? "dry-run" : "file";
  const source = input.source ?? "nocturna";
  if (!/^[a-z][a-z0-9-]{0,31}$/.test(source))
    return {
      ok: false as const,
      problems: '`source` must be a lowercase agent id (for example "wraith")',
    };
  const findings = input.issues ?? [];
  if (findings.length === 0)
    return { ok: false as const, problems: `\`${action}\` needs at least one finding` };
  return { ok: true as const, runAt, action, source, findings };
};

const prepare = Effect.fn("spectre.issues.file.prepare")(function* (
  cwd: string,
  repo: string,
  source: string,
  action: "file" | "dry-run",
) {
  const unlabeled = action === "dry-run" ? undefined : yield* ensureLabels(cwd, repo, source);
  if (unlabeled !== undefined) return { ok: false as const, problems: unlabeled };
  const existing = yield* listExisting(cwd, repo, source);
  if (typeof existing === "string") return { ok: false as const, problems: existing };
  return { ok: true as const, existing };
});

const file = Effect.fn("spectre.issues.file.run")(function* (
  cwd: string,
  input: Fields,
  options: Options,
) {
  const start = startOf(input, options);
  if (!start.ok) return failure(start.problems, []);
  const { runAt, action, source, findings } = start;

  const repo = yield* resolveRepo(cwd, input.repo);
  if (!repo.ok) return failure(repo.problems, []);

  const prepared = yield* prepare(cwd, repo.repo, source, action);
  if (!prepared.ok) return failure(prepared.problems, []);
  const { existing } = prepared;

  const artifact = yield* writeArtifact(repo.repo, cwd, runAt, findings, source, options.home);

  const created: Created[] = [];
  const skipped: Skipped[] = [];
  const rendered: Rendered[] = [];
  const seen = new Set<string>();

  for (const finding of findings) {
    const hash = fingerprint(finding.key);
    if (seen.has(hash)) {
      skipped.push({ key: finding.key, reason: "duplicate" });
      continue;
    }
    seen.add(hash);

    const known = prior(existing, hash);
    if (known !== undefined) {
      skipped.push({ key: finding.key, reason: known });
      continue;
    }

    if (created.length + rendered.length >= MAX_ISSUES) {
      skipped.push({ key: finding.key, reason: "cap" });
      continue;
    }

    const made = yield* createOne(cwd, repo.repo, finding, hash, runAt, source, action);
    if (made.kind === "failed") return failure(made.problems, created);
    if (made.kind === "created") created.push(made.value);
    else rendered.push(made.value);
  }

  return {
    ok: true as const,
    output: {
      status: action === "dry-run" ? ("dry-run" as const) : ("filed" as const),
      repo: repo.repo,
      created,
      skipped,
      ...(action === "dry-run" ? { rendered } : {}),
      ...(artifact.artifact === undefined ? {} : { artifact: artifact.artifact }),
      ...(artifact.problems === undefined ? {} : { problems: artifact.problems }),
    },
  } satisfies Filed;
});

export const fileIssues = Effect.fn("spectre.issues.file")(function* (
  cwd: string,
  input: Fields,
  options: Options = {},
) {
  return yield* file(cwd, input, options);
});
