import { describe, expect, test } from "bun:test";
import type { Plugin, Skill } from "@opencode/plugin/effect";
import { AbsolutePath } from "@opencode/schema/schema";
import { Effect, Stream } from "effect";
import { update } from "../../skills";
import { useTempDirs } from "../fixture";

const temp = useTempDirs("skill-triggers");
const KEY = "spectre.principles";

interface ToolAfterEvent {
  readonly tool: string;
  readonly sessionID: string;
  readonly agent: string;
  readonly messageID: string;
  readonly id: string;
  readonly input: unknown;
  readonly status: "completed" | "error";
  readonly result?: unknown;
}

interface PromptEvent {
  readonly sessionID: string;
  readonly prompt: { readonly text: string; readonly skills?: ReadonlyArray<{ id: string }> };
}

const setup = async () => {
  const dir = temp();
  const puts: Array<{ sessionID: string; key: string; value: string }> = [];
  const removes: Array<{ sessionID: string; key: string }> = [];
  const hooks = new Map<string, Array<(event: never) => Effect.Effect<void>>>();
  const record = (name: string, cb: (event: never) => Effect.Effect<void>) => {
    const list = hooks.get(name) ?? [];
    list.push(cb);
    hooks.set(name, list);
    return Effect.void;
  };
  const ctx = {
    location: { directory: AbsolutePath.make(dir) },
    skill: {
      transform: (fn: (editor: { add: (info: Skill.Info) => void }) => void) =>
        Effect.sync(() => {
          fn({ add: () => {} });
          return { dispose: Effect.void };
        }),
    },
    event: { subscribe: () => Stream.empty },
    session: {
      hook: (name: string, cb: (event: never) => Effect.Effect<void>) => record(name, cb),
      instructions: {
        entry: {
          put: (args: { sessionID: string; key: string; value: string }) => {
            puts.push(args);
            return Effect.void;
          },
          remove: (args: { sessionID: string; key: string }) => {
            removes.push(args);
            return Effect.void;
          },
        },
      },
    },
    tool: {
      hook: (name: string, cb: (event: never) => Effect.Effect<void>) => record(`tool:${name}`, cb),
    },
  } as unknown as Plugin.Context;

  await Effect.runPromise(Effect.scoped(update(ctx)));

  const emitTool = async (event: ToolAfterEvent) => {
    for (const callback of hooks.get("tool:execute.after") ?? []) {
      await Effect.runPromise(callback(event as never));
    }
  };
  const emitPrompt = async (event: PromptEvent) => {
    for (const callback of hooks.get("prompt") ?? []) {
      await Effect.runPromise(callback(event as never));
    }
  };

  return { puts, removes, emitTool, emitPrompt };
};

const tool = (
  overrides: Partial<ToolAfterEvent> & Pick<ToolAfterEvent, "tool" | "input">,
): ToolAfterEvent => ({
  sessionID: "ses_root",
  agent: "spectre",
  messageID: "msg_1",
  id: "call_1",
  status: "completed",
  ...overrides,
});

describe("skill trigger guard", () => {
  test("reminds unloaded principle leaves after edits, a test run, and a README write, and clears them as they load", async () => {
    const { puts, removes, emitTool } = await setup();

    for (const path of ["src/a.ts", "src/b.ts", "src/c.ts"]) {
      await emitTool(tool({ tool: "edit", input: { path } }));
    }
    await emitTool(tool({ tool: "shell", input: { command: "cd repo && bun test" } }));
    await emitTool(tool({ tool: "write", input: { path: "README.md", content: "# title" } }));

    expect(puts.length).toBeGreaterThan(0);
    const reminded = puts.at(-1);
    expect(reminded?.key).toBe(KEY);
    expect(reminded?.value).toContain("principle-hygiene");
    expect(reminded?.value).toContain("principle-sequence-verifiable-units");
    expect(reminded?.value).toContain("principle-verification");
    expect(reminded?.value).toContain("principle-progressive-disclosure");
    expect(reminded?.value).toContain("skill({ id })");

    const named = [...new Set(reminded?.value.match(/principle-[a-z0-9-]+/g) ?? [])];
    expect(named.length).toBeGreaterThan(0);
    for (const id of named) {
      await emitTool(tool({ tool: "skill", input: { id } }));
    }
    expect(removes.at(-1)).toEqual({ sessionID: "ses_root", key: KEY });
  });

  test("skips a loaded leaf, resets at the next prompt, and ignores non-spectre sessions", async () => {
    const { puts, removes, emitTool, emitPrompt } = await setup();

    await emitTool(tool({ tool: "skill", input: { id: "principle-hygiene" } }));
    for (const path of ["src/a.ts", "src/b.ts", "src/c.ts"]) {
      await emitTool(tool({ tool: "edit", input: { path } }));
    }
    expect(puts.at(-1)?.key).toBe(KEY);
    expect(puts.at(-1)?.value).not.toContain("principle-hygiene");
    expect(puts.at(-1)?.value).toContain("principle-sequence-verifiable-units");

    await emitPrompt({ sessionID: "ses_root", prompt: { text: "next task" } });
    expect(removes.at(-1)).toEqual({ sessionID: "ses_root", key: KEY });

    const before = puts.length;
    for (const path of ["ops/a.ts", "ops/b.ts", "ops/c.ts"]) {
      await emitTool(
        tool({ tool: "edit", input: { path }, agent: "operator", sessionID: "ses_operator" }),
      );
    }
    expect(puts).toHaveLength(before);
  });

  test("fires test-for-truth and fix-root-causes for repeated failing verification commands", async () => {
    const { puts, emitTool } = await setup();

    for (const id of ["fail_1", "fail_2"]) {
      await emitTool(
        tool({
          tool: "shell",
          id,
          input: { command: "bun test" },
          status: "error",
        }),
      );
    }

    expect(puts.at(-1)?.value).toContain("principle-test-for-truth");
    expect(puts.at(-1)?.value).toContain("principle-fix-root-causes");
  });

  test("fires test-behavior-not-implementation and evidence on a test file edit", async () => {
    const { puts, emitTool } = await setup();

    await emitTool(tool({ tool: "edit", input: { path: "test/skills/triggers.test.ts" } }));

    expect(puts.at(-1)?.value).toContain("principle-test-behavior-not-implementation");
    expect(puts.at(-1)?.value).toContain("principle-evidence");
  });
});
