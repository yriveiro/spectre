import { rename } from "node:fs/promises";
import { basename, join } from "node:path";
import { AbsolutePath } from "@opencode/schema/schema";
import { Effect, Schema, Semaphore } from "effect";
import { type Claim, parse, render } from "./neuron";

export class LedgerError extends Schema.TaggedError<LedgerError>()("Brain.LedgerError", {
  path: Schema.String,
  message: Schema.String,
}) {}

const fail = (path: string, message: string): LedgerError => new LedgerError({ path, message });

export type Edge = {
  readonly kind: "relates" | "supersedes" | "contradicts" | "derived-from" | "demoted";
  readonly from: string;
  readonly to: string | null;
  readonly why: string;
  readonly at: string;
  readonly until: string | null;
};

export type Draft = {
  readonly kind: Claim["kind"];
  readonly claim: string;
  readonly subject: ReadonlyArray<string>;
  readonly body?: string | undefined;
};

export type Brain = {
  readonly claims: ReadonlyArray<Claim>;
  readonly edges: ReadonlyArray<Edge>;
  readonly problems: ReadonlyArray<string>;
};

const EdgeRow = Schema.Struct({
  kind: Schema.Literals(["relates", "supersedes", "contradicts", "derived-from", "demoted"]),
  from: Schema.NonEmptyString,
  to: Schema.optionalKey(Schema.Union([Schema.String, Schema.Null])),
  why: Schema.String,
  at: Schema.optionalKey(Schema.String),
  until: Schema.optionalKey(Schema.Union([Schema.String, Schema.Null])),
});

const row = (edge: Edge) => ({
  kind: edge.kind,
  from: edge.from,
  to: edge.to,
  why: edge.why,
  at: edge.at,
  until: edge.until,
});

const edgeOf = (line: string): Edge | undefined => {
  let raw: unknown;
  try {
    raw = JSON.parse(line);
  } catch {
    return undefined;
  }

  const decoded = Schema.decodeUnknownOption(EdgeRow)(raw);
  if (decoded._tag === "None") return undefined;
  const row = decoded.value;
  return {
    kind: row.kind,
    from: row.from,
    to: row.to ?? null,
    why: row.why,
    at: row.at ?? "",
    until: row.until ?? null,
  };
};

const sameRelation = (one: Edge, two: Edge): boolean =>
  one.kind === two.kind &&
  one.from === two.from &&
  one.to === two.to &&
  one.why === two.why &&
  one.until === two.until;

const expired = (until: string | null, now: number): boolean =>
  until !== null && Date.parse(until) <= now;

export const live = (edges: ReadonlyArray<Edge>): ReadonlyArray<Edge> => {
  const now = Date.now();
  return edges.filter((edge) => !expired(edge.until, now));
};

export const ledger = (project: AbsolutePath) => {
  const brain = AbsolutePath.make(join(project, ".spectre", "brain"));
  const neurons = AbsolutePath.make(join(brain, "neurons"));
  const synapses = AbsolutePath.make(join(brain, "synapses.ndjson"));
  const gate = Semaphore.makeUnsafe(1);

  const text = (path: AbsolutePath): Effect.Effect<string, LedgerError> =>
    Effect.tryPromise({
      try: async () => {
        const file = Bun.file(path);
        return (await file.exists()) ? await file.text() : "";
      },
      catch: (cause) => fail(String(path), `cannot read ${basename(path)}: ${cause}`),
    });

  const write = (path: AbsolutePath, contents: string): Effect.Effect<void, LedgerError> =>
    Effect.tryPromise({
      try: async () => {
        const tmp = AbsolutePath.make(`${path}.${Bun.randomUUIDv7()}.tmp`);
        await Bun.write(tmp, "");
        const sink = Bun.file(tmp).writer();
        sink.write(contents);
        await sink.flush();
        await sink.end();
        try {
          await rename(tmp, path);
        } catch (cause) {
          await Bun.file(tmp)
            .unlink()
            .catch(() => undefined);
          throw cause;
        }
      },
      catch: (cause) => fail(String(path), `cannot write ${basename(path)}: ${cause}`),
    });

  const notes = (dir: AbsolutePath): Effect.Effect<ReadonlyArray<string>, LedgerError> =>
    Effect.tryPromise({
      try: async () => {
        const found: Array<string> = [];
        try {
          for await (const entry of new Bun.Glob("*.md").scan({ cwd: dir, onlyFiles: true }))
            found.push(entry);
        } catch (cause) {
          if ((cause as { code?: unknown }).code !== "ENOENT") throw cause;
        }
        return found.toSorted();
      },
      catch: (cause) => fail(String(dir), `cannot list ${basename(dir)}: ${cause}`),
    });

  const append = (edge: Edge): Effect.Effect<boolean, LedgerError> =>
    gate.withPermits(1)(
      Effect.gen(function* () {
        if (edge.why.trim().length === 0)
          return yield* Effect.fail(
            fail(String(synapses), `a ${edge.kind} edge from ${edge.from} must say why it exists`),
          );

        const current = yield* text(synapses);
        const rows = current
          .split("\n")
          .filter((line) => line.length > 0)
          .map(edgeOf);

        // `until` is part of the identity, so a re-run that reproduces the same window
        // writes nothing while a later call can still give an open relation an end. The
        // superseded line stays on disk, and `live` is what drops it.
        if (rows.some((seen) => seen !== undefined && sameRelation(seen, edge))) return false;

        const head = current.length === 0 || current.endsWith("\n") ? current : `${current}\n`;
        yield* write(synapses, `${head}${JSON.stringify(row(edge))}\n`);
        return true;
      }),
    );

  const mint = (draft: Draft): Effect.Effect<Claim, LedgerError> =>
    gate.withPermits(1)(
      Effect.gen(function* () {
        const id = Bun.randomUUIDv7();
        const path = AbsolutePath.make(join(neurons, `${id}.md`));
        const claim: Claim = {
          id,
          kind: draft.kind,
          claim: draft.claim,
          subject: draft.subject,
          at: new Date().toISOString(),
          path,
        };
        yield* write(path, render(claim, draft.body));
        return claim;
      }),
    );

  const read = (): Effect.Effect<Brain, LedgerError> =>
    Effect.gen(function* () {
      const problems: Array<string> = [];
      const claims: Array<Claim> = [];
      const names = yield* notes(neurons);

      for (const name of names) {
        const path = AbsolutePath.make(join(neurons, name));
        const body = yield* Effect.result(text(path));
        if (body._tag === "Failure") {
          problems.push(body.failure.message);
          continue;
        }
        const parsed = yield* Effect.result(parse(body.success, path));
        if (parsed._tag === "Failure") problems.push(parsed.failure.message);
        else claims.push(parsed.success);
      }

      const edges: Array<Edge> = [];
      for (const line of (yield* text(synapses)).split("\n")) {
        if (line.length === 0) continue;
        const edge = edgeOf(line);
        if (edge === undefined) problems.push(`${basename(synapses)}: ${line} is not an edge`);
        else edges.push(edge);
      }

      return {
        claims: claims.toSorted((one, two) => (one.id < two.id ? -1 : one.id > two.id ? 1 : 0)),
        edges: live(edges),
        problems,
      };
    });

  return { append, mint, read };
};
