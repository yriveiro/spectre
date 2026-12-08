import { describe, expect, test } from "bun:test";
import type { Schema } from "effect";

/**
 * The host advertises a tool's `input` as JSON Schema, then decodes the model's
 * JSON payload with Effect's decoder. A schema whose TypeScript type is a class
 * instance advertises a primitive and refuses every payload JSON can carry.
 * `tools/FOR_AGENTS.md` states the rule; this walks every registered tool so a
 * new schema cannot reintroduce it.
 */
const REFUSED = new Set([
  "effect/schema/URL",
  "effect/schema/Date",
  "BigInt",
  "effect/schema/Uint8Array",
  "effect/schema/URLSearchParams",
  "effect/schema/FormData",
]);

const MARKER = "~effect/Schema";

const refusedIn = (node: unknown, found: Set<string> = new Set()): string[] => {
  if (Array.isArray(node)) {
    for (const one of node) refusedIn(one, found);
    return [...found];
  }
  if (typeof node !== "object" || node === null) return [...found];
  const record = node as Record<string, unknown>;
  if (record[MARKER] !== undefined) {
    if (record._tag === "BigInt") found.add("BigInt");
    if (record._tag === "Declaration") {
      const annotations = record.annotations as { representation?: { id?: string } } | undefined;
      const id = annotations?.representation?.id;
      if (id !== undefined && REFUSED.has(id)) found.add(id);
    }
  }
  for (const value of Object.values(record)) refusedIn(value, found);
  return [...found];
};

describe("tool schemas survive the Code Mode JSON boundary", () => {
  test("no registered input or output schema resolves to a class instance", async () => {
    const ctx = { location: { project: { id: "p", directory: "/d", canonical: "/d" } } } as never;
    const registered = [
      (await import("../../tools/definitions/brain")).brain(ctx),
      (await import("../../tools/definitions/canvas")).canvases(ctx),
      (await import("../../tools/definitions/comments")).comments(ctx),
      (await import("../../tools/definitions/goal")).goal(ctx),
      (await import("../../tools/definitions/history")).historyTool(ctx),
      (await import("../../tools/definitions/nocturna")).nocturnaTool(ctx),
      (await import("../../tools/definitions/papercuts")).papercuts(ctx),
      (await import("../../tools/definitions/pr")).pr(ctx),
      (await import("../../tools/definitions/prose")).prose(ctx),
      (await import("../../tools/definitions/routing")).routing(ctx),
      (await import("../../tools/definitions/search")).ripwire(ctx),
      (await import("../../tools/definitions/search")).search(ctx),
      (await import("../../tools/definitions/skills")).skillsTool(),
      (await import("../../tools/definitions/solidjs")).solidjs(ctx),
      (await import("../../tools/definitions/stack")).stack(ctx),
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
