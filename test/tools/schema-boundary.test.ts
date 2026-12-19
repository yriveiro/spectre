import { describe, expect, test } from "bun:test";
import { Effect, Layer, Schema } from "effect";

/**
 * The host advertises a tool's `input` as JSON Schema, then decodes the model's
 * JSON payload with Effect's decoder. A schema whose TypeScript type is a class
 * instance advertises a primitive and refuses every payload JSON can carry.
 * `tools/FOR_AGENTS.md` states the rule. This walks the tool factories that
 * `test/tools/reachable.test.ts` also enumerates, so a new tool joins both.
 * A schema with a JSON-safe encoding, such as `Schema.URLFromString`, decodes
 * from a plain string and passes.
 */
const REFUSED = new Set([
  "effect/schema/URL",
  "effect/schema/Date",
  "BigInt",
  "effect/schema/Uint8Array",
  "effect/schema/URLSearchParams",
  "effect/schema/FormData",
  "effect/schema/File",
  "effect/schema/RegExp",
]);

const JSON_SAFE = new Set([
  "String",
  "Number",
  "Boolean",
  "Objects",
  "Arrays",
  "Literals",
  "Null",
  "Unknown",
]);

const MARKER = "~effect/Schema";

const encodedAsJson = (record: Record<string, unknown>): boolean => {
  const encoding = record.encoding;
  if (!Array.isArray(encoding)) return false;
  return encoding.some((one) => {
    const to = (one as { to?: { _tag?: unknown } } | undefined)?.to;
    return typeof to?._tag === "string" && JSON_SAFE.has(to._tag);
  });
};

const refusedNode = (record: Record<string, unknown>): string[] => {
  if (record[MARKER] === undefined || encodedAsJson(record)) return [];
  if (record._tag === "BigInt") return ["BigInt"];
  if (record._tag !== "Declaration") return [];
  const annotations = record.annotations as { representation?: { id?: string } } | undefined;
  const id = annotations?.representation?.id;
  return id !== undefined && REFUSED.has(id) ? [id] : [];
};

const refusedIn = (node: unknown, found: Set<string> = new Set()): string[] => {
  if (Array.isArray(node)) {
    for (const one of node) refusedIn(one, found);
    return [...found];
  }
  if (typeof node !== "object" || node === null) return [...found];
  const record = node as Record<string, unknown>;
  for (const id of refusedNode(record)) found.add(id);
  for (const value of Object.values(record)) refusedIn(value, found);
  return [...found];
};

describe("tool schemas survive the Code Mode JSON boundary", () => {
  test("the guard refuses a class schema and accepts its string encoding", () => {
    expect(refusedIn(Schema.File.ast)).toEqual(["effect/schema/File"]);
    expect(refusedIn(Schema.RegExp.ast)).toEqual(["effect/schema/RegExp"]);
    expect(refusedIn(Schema.URL.ast)).toEqual(["effect/schema/URL"]);
    expect(refusedIn(Schema.URLFromString.ast)).toEqual([]);
    expect(refusedIn(Schema.DateFromString.ast)).toEqual([]);
    expect(refusedIn(Schema.BigIntFromString.ast)).toEqual([]);
  });

  test("no listed tool input or output schema resolves to a class instance", async () => {
    const ctx = { location: { project: { id: "p", directory: "/d", canonical: "/d" } } } as never;
    const stackModule = await import("../../tools/definitions/stack");
    const stackBuilt = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          return yield* Layer.build(stackModule.stackAppLayer("/d"));
        }),
      ),
    );
    const historyModule = await import("../../tools/definitions/history");
    const historyBuilt = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          return yield* Layer.build(historyModule.historyAppLayer("/d"));
        }),
      ),
    );
    const registered = [
      (await import("../../tools/definitions/brain")).brain(ctx),
      (await import("../../tools/definitions/canvas")).canvases(ctx),
      (await import("../../tools/definitions/comments")).comments(ctx),
      (await import("../../tools/definitions/gh-stack")).ghStack(ctx),
      (await import("../../tools/definitions/goal")).goal(ctx),
      historyModule.historyTool(historyBuilt),
      (await import("../../tools/definitions/issues")).issues(ctx),
      (await import("../../tools/definitions/nocturna")).nocturnaTool(ctx),
      (await import("../../tools/definitions/papercuts")).papercuts(ctx),
      (await import("../../tools/definitions/pr")).pr(ctx),
      (await import("../../tools/definitions/prose")).prose(ctx),
      (await import("../../tools/definitions/routing")).routing(ctx),
      (await import("../../tools/definitions/search")).ripwire(ctx),
      (await import("../../tools/definitions/search")).search(ctx),
      (await import("../../tools/definitions/skills")).skillsTool(),
      (await import("../../tools/definitions/solidjs")).solidjs(ctx),
      stackModule.stack(stackBuilt),
      (await import("../../tools/definitions/stack-profile")).stackProfile(ctx),
      (await import("../../tools/definitions/worktrees")).worktrees(ctx),
    ];

    const offenders = registered.flatMap((tool) =>
      (["input", "output"] as const).flatMap((side) => {
        const schema = tool[side];
        if (schema === undefined) return [];
        const found = refusedIn((schema as Schema.Schema<unknown> & { ast?: unknown }).ast);
        return found.length === 0 ? [] : [{ tool: tool.name, side, found }];
      }),
    );

    expect(offenders).toEqual([]);
  });
});

describe("measured claims tools/FOR_AGENTS.md rests on", () => {
  test("a brand emits the wrapped JSON schema and accepts plain JSON", () => {
    const UserId = Schema.String.pipe(Schema.brand("UserId"));
    const doc = Schema.toJsonSchemaDocument(Schema.Struct({ id: UserId })).schema;
    expect(doc).toEqual({
      type: "object",
      properties: { id: { type: "string" } },
      required: ["id"],
      additionalProperties: true,
    });
    const payload: unknown = { id: "abc" };
    expect(Schema.decodeUnknownOption(Schema.Struct({ id: UserId }))(payload)).toMatchObject({
      _tag: "Some",
      value: { id: "abc" },
    });
  });

  test("optional advertises a null union and encodes undefined as null; optionalKey does neither", () => {
    const Opt = Schema.Struct({
      a: Schema.optional(Schema.String),
      b: Schema.optionalKey(Schema.String),
    });
    const doc = Schema.toJsonSchemaDocument(Opt).schema as {
      properties: Record<string, unknown>;
    };
    expect(doc.properties.a).toEqual({ anyOf: [{ type: "string" }, { type: "null" }] });
    expect(doc.properties.b).toEqual({ type: "string" });
    const enc = Schema.encodeSync(Schema.toCodecJson(Opt));
    expect(enc({ a: undefined })).toEqual({ a: null });
  });

  test("optionalKey decode rejects explicit undefined and optional decode rejects null", () => {
    const Opt = Schema.Struct({
      a: Schema.optional(Schema.String),
      b: Schema.optionalKey(Schema.String),
    });
    const withUndefined: unknown = { b: undefined };
    const withNull: unknown = { a: null };
    expect(
      Effect.runSync(Effect.result(Schema.decodeUnknownEffect(Opt)(withUndefined))),
    ).toMatchObject({ _tag: "Failure" });
    expect(Effect.runSync(Effect.result(Schema.decodeUnknownEffect(Opt)(withNull)))).toMatchObject({
      _tag: "Failure",
    });
  });
});
