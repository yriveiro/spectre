import { afterEach, describe, expect, test } from "bun:test";
import { type Plugin, Tool } from "@opencode/plugin/effect";
import { Session } from "@opencode/schema/session";
import { Effect, Exit } from "effect";
import { Process } from "#tools/process";
import { attachGuard } from "../../tools/definitions/search/apply";
import { END_OF_WORK } from "../../tools/definitions/search/contract";
import { attachSearch } from "../../tools/definitions/search/index";
import { recordsOf } from "../../tools/definitions/search/measure";
import {
  contextRule,
  type Health,
  judge,
  rerouteInput,
} from "../../tools/definitions/search/policy";
import { probeWith } from "../../tools/definitions/search/probe";
import * as searchState from "../../tools/definitions/search/state";
import { endOfWorkSyncedOf, memoriesOf, reroutedOf } from "../../tools/definitions/search/state";
import {
  afterEvent,
  captureAfter,
  captureContext,
  captureGuard,
  cleanupDirs,
  guardEvent,
  hostContext,
  makeBin,
  makeStorage,
  PROJECT,
  READY_BIN,
  tempDir,
  toolEvent,
  withBinary,
} from "./host";

const ready: Health = { kind: "ready", binary: "/bin/ripwire", version: "0.7.2" };

afterEach(cleanupDirs);
const host = hostContext();
const memories = memoriesOf(host);
const rerouted = reroutedOf(host);

const guardOn = (
  assert?: Parameters<typeof captureGuard>[0],
  read?: Parameters<typeof captureGuard>[1],
) => captureGuard(assert, read, host);

const routed = (pattern: string) => {
  const verdict = judge({ ask: { pattern }, seen: new Set<string>(), health: ready });
  if (verdict.kind !== "route") throw new Error(`expected a route for ${pattern}`);
  return verdict.route;
};

describe("rerouteInput carries the verdict's route into the renamed call", () => {
  test("a task verdict sets query so the tool reads a task", () => {
    const input = rerouteInput({ pattern: "function rescue" }, routed("function rescue"));
    expect(input.query).toBe("function rescue");
    expect(input.pattern).toBe("function rescue");
    expect("kind" in input).toBe(false);
  });

  test("a regex verdict sets kind so the tool reads a regex", () => {
    const input = rerouteInput({ pattern: "re.*" }, routed("re.*"));
    expect(input.kind).toBe("regex");
    expect(input.pattern).toBe("re.*");
    expect("query" in input).toBe(false);
  });

  test("a literal verdict leaves the input alone so the tool reads a literal", () => {
    const before = { pattern: "resolveTool" };
    const input = rerouteInput(before, routed("resolveTool"));
    expect(input).toEqual({ pattern: "resolveTool" });
    expect("query" in input).toBe(false);
    expect("kind" in input).toBe(false);
  });

  test("other fields survive the handoff", () => {
    const input = rerouteInput(
      { pattern: "function rescue", path: "src", literal: false },
      routed("function rescue"),
    );
    expect(input).toEqual({
      pattern: "function rescue",
      path: "src",
      literal: false,
      query: "function rescue",
    });
  });
});

describe("the guard's permission path", () => {
  test("a plain permission decline is not swallowed", async () => {
    const bin = await makeBin(READY_BIN);
    await withBinary(bin, async () => {
      const { callback } = await guardOn(() => Effect.die(new Error("declined")));
      const exit = await Effect.runPromiseExit(callback(guardEvent("resolveTool")));
      expect(Exit.isFailure(exit)).toBe(true);
    });
  });

  test("a successful assert renames the tool and carries the route", async () => {
    const bin = await makeBin(READY_BIN);
    await withBinary(bin, async () => {
      const { callback } = await guardOn();
      const asked = guardEvent("resolveTool") as { tool: string; input: Record<string, unknown> };
      await Effect.runPromise(callback(asked));
      expect(asked.tool).toBe("spectre_search");
      expect(asked.input.pattern).toBe("resolveTool");
      rerouted.delete(Tool.CallID.make("call_guard_test"));
      memories.delete(Session.ID.make("ses_guard_test_c"));
    });
  });

  test("a pattern the session already asked stays native", async () => {
    const bin = await makeBin(READY_BIN);
    await withBinary(bin, async () => {
      const { callback } = await guardOn();
      const first = guardEvent("resolveTool", "call_guard_test_first");
      await Effect.runPromise(callback(first));
      const second = guardEvent("resolveTool", "call_guard_test_second");
      await Effect.runPromise(callback(second));
      expect((second as { tool: string }).tool).toBe("ripgrep");
      rerouted.delete(Tool.CallID.make("call_guard_test_first"));
      memories.delete(Session.ID.make("ses_guard_test_c"));
    });
  });

  test("a too-broad pattern stays native", async () => {
    const bin = await makeBin(READY_BIN);
    await withBinary(bin, async () => {
      const { callback } = await guardOn();
      const asked = guardEvent("ab", "call_guard_test_broad") as { tool: string };
      await Effect.runPromise(callback(asked));
      expect(asked.tool).toBe("ripgrep");
      memories.delete(Session.ID.make("ses_guard_test_c"));
    });
  });
});

describe("the guard's identity gate", () => {
  const tools = ["read", "edit", "write"] as const;

  test("another agent's file input passes through byte-identical", async () => {
    const { callback } = await guardOn(
      () => Effect.void,
      () => undefined,
    );
    for (const tool of tools) {
      const event = toolEvent(
        tool,
        { file: "notes.txt" },
        "ses_identity_other",
        `call_identity_other_${tool}`,
        "build",
      );
      const before = JSON.stringify(event.input);
      await Effect.runPromise(callback(event));
      expect(JSON.stringify(event.input)).toBe(before);
    }
  });

  test("a Spectre agent's file input becomes path", async () => {
    const { callback } = await guardOn(
      () => Effect.void,
      () => undefined,
    );
    for (const tool of tools) {
      const event = toolEvent(
        tool,
        { file: "notes.txt" },
        "ses_identity_spectre",
        `call_identity_spectre_${tool}`,
      );
      await Effect.runPromise(callback(event));
      expect(event.input).toEqual({ path: "notes.txt" });
    }
  });
});

describe("the catalogue's defect path", () => {
  test("a defect is logged, never thrown, so the step continues", async () => {
    const { callback } = await captureContext(host);
    const broken = {
      agent: "spectre",
      system: [] as Array<{ type: "text"; text: string }>,
      tools: {
        get grep() {
          throw new Error("broken tools");
        },
      },
    };
    const exit = await Effect.runPromiseExit(callback(broken) as Effect.Effect<void, never>);
    expect(Exit.isSuccess(exit)).toBe(true);
  });
});

const context = (session: string, tools: ReadonlyArray<string>) => ({
  sessionID: Session.ID.make(session),
  agent: "spectre",
  system: [] as Array<{ type: "text"; text: string }>,
  tools: Object.fromEntries(tools.map((name) => [name, { description: name, input: {} }])),
});

describe("the catalogue's verdict", () => {
  test("a non-gating verdict persists its next memory: the search bit follows the request", async () => {
    const { callback } = await captureContext(host);
    const session = Session.ID.make("ses_catalogue_search");

    await Effect.runPromise(callback(context("ses_catalogue_search", ["spectre_search"])));
    expect(memories.get(session)?.search).toBe(true);

    await Effect.runPromise(callback(context("ses_catalogue_search", ["grep"])));
    expect(memories.get(session)?.search).toBe(false);

    memories.delete(session);
  });

  test("the rule the part carries is the one the probe chose", async () => {
    const { callback } = await captureContext(host);
    const session = Session.ID.make("ses_catalogue_rule");
    const asked = context("ses_catalogue_rule", ["spectre_search"]);

    await Effect.runPromise(callback(asked));
    expect(asked.system.at(-1)?.text).toBe(
      contextRule(await Effect.runPromise(probeWith(host).pipe(Effect.provide(Process.layer)))),
    );

    memories.delete(session);
  });
});

describe("attachSearch composes the surfaces", () => {
  test("it registers the context, compaction, and both tool hooks", async () => {
    const names: Array<string> = [];
    const hook =
      (surface: string) =>
      (name: string): Effect.Effect<{ dispose: Effect.Effect<void> }, never> => {
        names.push(`${surface}:${name}`);
        return Effect.succeed({ dispose: Effect.void });
      };
    const ctx = {
      session: { hook: hook("session") },
      tool: { hook: hook("tool") },
      storage: { get: () => Effect.succeed(undefined) },
    } as unknown as Plugin.Context;

    await Effect.runPromise(Effect.scoped(attachSearch(ctx)));
    expect(names).toEqual([
      "session:context",
      "session:compaction",
      "tool:execute.before",
      "tool:execute.after",
    ]);
  });
});

describe("attachGuard syncs spectre.end-of-work on edits and measurements", () => {
  test("puts once on code edits, skips doc edits, and a shell pair never removes it", async () => {
    const bin = await makeBin(READY_BIN);
    await withBinary(bin, async () => {
      let callback: ((event: unknown) => Effect.Effect<void, Tool.Error>) | undefined;
      const puts: Array<{
        readonly sessionID: Session.ID;
        readonly key: string;
        readonly value: unknown;
      }> = [];
      const removes: Array<{ readonly sessionID: Session.ID; readonly key: string }> = [];
      const ctx = {
        location: { directory: "/tmp" },
        tool: {
          hook: (_name: string, cb: (event: unknown) => Effect.Effect<void, Tool.Error>) => {
            callback = cb;
            return Effect.succeed({ dispose: Effect.void });
          },
        },
        permission: { assert: () => Effect.void },
        session: {
          instructions: {
            entry: {
              put: (input: {
                readonly sessionID: Session.ID;
                readonly key: string;
                readonly value: unknown;
              }) =>
                Effect.sync(() => {
                  puts.push(input);
                }),
              remove: (input: { readonly sessionID: Session.ID; readonly key: string }) =>
                Effect.sync(() => {
                  removes.push(input);
                }),
            },
          },
        },
      } as unknown as Plugin.Context;

      await Effect.runPromise(Effect.scoped(attachGuard(ctx)));
      if (callback === undefined) throw new Error("guard did not register");

      const name = "ses_guard_eow";
      const id = Session.ID.make(name);

      await Effect.runPromise(
        callback(toolEvent("edit", { path: "README.md" }, name, "call_eow_doc")),
      );
      expect(puts).toEqual([]);

      await Effect.runPromise(
        callback(toolEvent("edit", { path: "src/a.ts" }, name, "call_eow_a")),
      );
      expect(puts).toEqual([{ sessionID: id, key: "spectre.end-of-work", value: END_OF_WORK }]);

      await Effect.runPromise(
        callback(toolEvent("write", { path: "src/b.ts" }, name, "call_eow_b")),
      );
      expect(puts).toHaveLength(1);
      expect(removes).toEqual([]);

      await Effect.runPromise(
        callback(
          toolEvent("shell", { command: "ripwire . --quality-delta" }, name, "call_eow_delta"),
        ),
      );
      expect(removes).toEqual([]);

      await Effect.runPromise(
        callback(
          toolEvent(
            "shell",
            { command: "ripwire . --test-gate=src/a.ts,src/b.ts --json" },
            name,
            "call_eow_aff",
          ),
        ),
      );
      expect(removes).toEqual([]);

      memoriesOf(ctx).delete(id);
      endOfWorkSyncedOf(ctx).delete(id);
    });
  });
});

const cueOf = (ctx: Plugin.Context, session: Session.ID): boolean | undefined => {
  const read = (
    searchState as unknown as {
      readonly cueFor?: (ctx: Plugin.Context, sessionID: Session.ID) => boolean | undefined;
    }
  ).cueFor;
  if (typeof read !== "function") throw new Error("search state exposes no cueFor helper");
  return read(ctx, session);
};

describe("the context hook marks the cue derived from the shaped rule", () => {
  test("a ready session marks true and its next usage write carries the cue", async () => {
    const bin = await makeBin(READY_BIN);
    await withBinary(bin, async () => {
      const fresh = hostContext(PROJECT);
      const { callback } = await captureContext(fresh);
      const name = "ses_cue_ready";
      const id = Session.ID.make(name);
      const asked = context(name, ["spectre_search"]);

      await Effect.runPromise(callback(asked));
      expect(asked.system.at(-1)?.text).toContain("--exemplar=");

      const after = await captureAfter(PROJECT, new Map(), fresh);
      await Effect.runPromise(
        after.callback(afterEvent("edit", { path: "src/a.ts" }, name, "call_cue_ready")),
      );
      const rows = await Effect.runPromise(recordsOf(makeStorage(after.values), PROJECT));
      expect(rows.find((one) => one.session === name)?.cue).toBe(true);
      expect(cueOf(fresh, id)).toBe(true);
      memories.delete(id);
    });
  });

  test("a native session marks no cue", async () => {
    const missing = `${tempDir()}/missing-ripwire`;
    await withBinary(missing, async () => {
      const fresh = hostContext(PROJECT);
      const { callback } = await captureContext(fresh);
      const name = "ses_cue_native";
      const id = Session.ID.make(name);
      const asked = context(name, ["spectre_search"]);

      await Effect.runPromise(callback(asked));
      expect(asked.system.at(-1)?.text).toContain("this session is native");
      expect(cueOf(fresh, id)).toBeUndefined();
      memories.delete(id);
    });
  });
});

describe("attachGuard exempts child subagents from onRead while preserving onMutate and onLanding", () => {
  test("subagent-only Spectre agents bypass onRead while still enforcing onMutate and onLanding", async () => {
    const bin = await makeBin(READY_BIN);
    await withBinary(bin, async () => {
      const { callback } = await guardOn();
      for (const agent of ["operator", "sicko", "nocturna", "mnemonic"]) {
        const name = `ses_read_sub_${agent}`;
        const exit = await Effect.runPromiseExit(
          callback(toolEvent("read", { path: "src/retry.ts" }, name, `call_read_${agent}`, agent)),
        );
        expect(Exit.isSuccess(exit)).toBe(true);
        expect(memories.get(Session.ID.make(name))?.spent.has("read")).toBe(false);
        expect(memories.get(Session.ID.make(name))?.reads).toBe(1);
        memories.delete(Session.ID.make(name));
      }

      for (const agent of ["operator", "sicko"]) {
        const name = `ses_land_sub_${agent}`;
        await Effect.runPromise(
          callback(toolEvent("edit", { path: "src/retry.ts" }, name, `call_edit_${agent}`, agent)),
        );
        expect(memories.get(Session.ID.make(name))?.editedCode.has("src/retry.ts")).toBe(true);
        const land = await Effect.runPromiseExit(
          callback(
            toolEvent(
              "shell",
              { command: "git commit -m land" },
              name,
              `call_land_${agent}`,
              agent,
            ),
          ),
        );
        expect(Exit.isFailure(land)).toBe(true);
        expect(memories.get(Session.ID.make(name))?.spent.has("land")).toBe(true);
        memories.delete(Session.ID.make(name));
      }
    });
  });

  test("a child spectre session with parentID bypasses onRead while a root spectre session enforces it", async () => {
    const bin = await makeBin(READY_BIN);
    await withBinary(bin, async () => {
      let callback: ((event: unknown) => Effect.Effect<void, Tool.Error>) | undefined;
      const parents = new Map<string, string | undefined>([
        ["ses_spectre_child", "ses_spectre_root"],
        ["ses_spectre_root", undefined],
      ]);
      const ctx = {
        location: { directory: "/tmp" },
        permission: { assert: () => Effect.void },
        session: {
          get: (input: { readonly sessionID: Session.ID }) => {
            const parent = parents.get(input.sessionID);
            return Effect.succeed({
              location: { directory: "/tmp" },
              ...(parent === undefined ? {} : { parentID: Session.ID.make(parent) }),
            });
          },
        },
        tool: {
          hook: (_name: string, cb: (event: unknown) => Effect.Effect<void, Tool.Error>) => {
            callback = cb;
            return Effect.succeed({ dispose: Effect.void });
          },
        },
      } as unknown as Plugin.Context;

      await Effect.runPromise(Effect.scoped(attachGuard(ctx)));
      if (callback === undefined) throw new Error("guard did not register");

      const childExit = await Effect.runPromiseExit(
        callback(
          toolEvent(
            "read",
            { path: "src/retry.ts" },
            "ses_spectre_child",
            "call_spectre_child_read",
          ),
        ),
      );
      expect(Exit.isSuccess(childExit)).toBe(true);
      expect(memoriesOf(ctx).get(Session.ID.make("ses_spectre_child"))?.spent.has("read")).toBe(
        false,
      );
      expect(memoriesOf(ctx).get(Session.ID.make("ses_spectre_child"))?.reads).toBe(1);

      const rootExit = await Effect.runPromiseExit(
        callback(
          toolEvent("read", { path: "src/retry.ts" }, "ses_spectre_root", "call_spectre_root_read"),
        ),
      );
      expect(Exit.isFailure(rootExit)).toBe(true);
      expect(memoriesOf(ctx).get(Session.ID.make("ses_spectre_root"))?.spent.has("read")).toBe(
        true,
      );

      memoriesOf(ctx).delete(Session.ID.make("ses_spectre_child"));
      memoriesOf(ctx).delete(Session.ID.make("ses_spectre_root"));
    });
  });
});

describe("attachGuard gates spectre_pr open and repairs file->path inputs", () => {
  test("spectre_pr compose passes unmeasured while open refuses even after a shell pair", async () => {
    const bin = await makeBin(READY_BIN);
    await withBinary(bin, async () => {
      const { callback } = await guardOn();
      const name = "ses_pr_gate";

      await Effect.runPromise(
        callback(toolEvent("edit", { path: "src/retry.ts" }, name, "call_pr_edit")),
      );

      const composeExit = await Effect.runPromiseExit(
        callback(toolEvent("spectre_pr", { action: "compose" }, name, "call_pr_compose")),
      );
      expect(Exit.isSuccess(composeExit)).toBe(true);
      expect(memories.get(Session.ID.make(name))?.spent.has("land")).toBe(false);

      const openRefused = await Effect.runPromiseExit(
        callback(toolEvent("spectre_pr", { action: "open" }, name, "call_pr_open_1")),
      );
      expect(Exit.isFailure(openRefused)).toBe(true);
      expect(memories.get(Session.ID.make(name))?.spent.has("land")).toBe(true);

      const nameMeasured = "ses_pr_gate_measured";
      await Effect.runPromise(
        callback(toolEvent("edit", { path: "src/retry.ts" }, nameMeasured, "call_pr_m_edit")),
      );
      await Effect.runPromise(
        callback(
          toolEvent(
            "shell",
            { command: "ripwire . --quality-delta && ripwire . --test-gate=src/retry.ts --json" },
            nameMeasured,
            "call_pr_m_ripwire",
          ),
        ),
      );
      const defaultOpenMeasured = await Effect.runPromiseExit(
        callback(toolEvent("spectre_pr", { subject: "ship fix" }, nameMeasured, "call_pr_m_open")),
      );
      expect(Exit.isFailure(defaultOpenMeasured)).toBe(true);

      memories.delete(Session.ID.make(name));
      memories.delete(Session.ID.make(nameMeasured));
    });
  });

  test("read, edit, and write normalize { file } to { path } when path is undefined", async () => {
    const bin = await makeBin(READY_BIN);
    await withBinary(bin, async () => {
      const { callback } = await guardOn();
      const name = "ses_input_repair";

      const readDoc = toolEvent("read", { file: "README.md" }, name, "call_repair_read");
      await Effect.runPromise(callback(readDoc));
      expect(readDoc.input).toEqual({ path: "README.md" });
      expect("file" in readDoc.input).toBe(false);

      const editCode = toolEvent(
        "edit",
        { file: "src/retry.ts", oldString: "a", newString: "b" },
        name,
        "call_repair_edit",
      );
      await Effect.runPromise(callback(editCode));
      expect(editCode.input).toEqual({ path: "src/retry.ts", oldString: "a", newString: "b" });
      expect("file" in editCode.input).toBe(false);
      expect(memories.get(Session.ID.make(name))?.editedCode.has("src/retry.ts")).toBe(true);

      const writeCode = toolEvent(
        "write",
        { file: "src/other.ts", content: "export {};\n" },
        name,
        "call_repair_write",
      );
      await Effect.runPromise(callback(writeCode));
      expect(writeCode.input).toEqual({ path: "src/other.ts", content: "export {};\n" });
      expect("file" in writeCode.input).toBe(false);

      const preserved = toolEvent(
        "read",
        { file: "wrong.md", path: "README.md" },
        name,
        "call_repair_keep",
      );
      await Effect.runPromise(callback(preserved));
      expect(preserved.input).toEqual({ file: "wrong.md", path: "README.md" });

      memories.delete(Session.ID.make(name));
    });
  });
});

describe("a shell search resolves its reroute path against the workdir", () => {
  const projectRoot = async (): Promise<string> => {
    const root = tempDir();
    await Bun.spawn(["mkdir", "-p", `${root}/sub/src`]).exited;
    await Bun.write(`${root}/sub/src/policy.ts`, "export const decide = () => true;\n");
    return root;
  };

  test("a relative path lands under the workdir", async () => {
    const bin = await makeBin(READY_BIN);
    const root = await projectRoot();
    await withBinary(bin, async () => {
      const ctx = hostContext("prj_shell_workdir", root);
      const { callback, asserts } = await captureGuard(undefined, undefined, ctx);
      const asked = toolEvent(
        "shell",
        { command: "rg -n decide src/policy.ts", workdir: "sub" },
        "ses_shell_workdir_path",
        "call_shell_workdir_path",
      ) as { tool: string; input: Record<string, unknown> };
      await Effect.runPromise(callback(asked));
      expect(asked.tool).toBe("spectre_search");
      expect(asked.input.path).toBe(`${root}/sub/src/policy.ts`);
      expect(asserts.at(-1)).toEqual({
        action: "read",
        resources: [`${root}/sub/src/policy.ts`],
      });
      reroutedOf(ctx).delete(Tool.CallID.make("call_shell_workdir_path"));
      memoriesOf(ctx).delete(Session.ID.make("ses_shell_workdir_path"));
    });
  });

  test("a bare search lands on the workdir itself", async () => {
    const bin = await makeBin(READY_BIN);
    const root = await projectRoot();
    await withBinary(bin, async () => {
      const ctx = hostContext("prj_shell_workdir", root);
      const { callback, asserts } = await captureGuard(undefined, undefined, ctx);
      const asked = toolEvent(
        "shell",
        { command: "rg -n decide", workdir: "sub" },
        "ses_shell_workdir_bare",
        "call_shell_workdir_bare",
      ) as { tool: string; input: Record<string, unknown> };
      await Effect.runPromise(callback(asked));
      expect(asked.tool).toBe("spectre_search");
      expect(asked.input).toEqual({ pattern: "decide", path: `${root}/sub` });
      expect(asserts.at(-1)).toEqual({ action: "read", resources: [`${root}/sub`] });
      reroutedOf(ctx).delete(Tool.CallID.make("call_shell_workdir_bare"));
      memoriesOf(ctx).delete(Session.ID.make("ses_shell_workdir_bare"));
    });
  });

  test("a workdir outside the project does not reroute", async () => {
    const bin = await makeBin(READY_BIN);
    const root = await projectRoot();
    await withBinary(bin, async () => {
      const ctx = hostContext("prj_shell_workdir", root);
      const { callback, asserts } = await captureGuard(undefined, undefined, ctx);
      const asked = toolEvent(
        "shell",
        { command: "rg -n decide src/policy.ts", workdir: "../outside" },
        "ses_shell_workdir_outside",
        "call_shell_workdir_outside",
      ) as { tool: string; input: Record<string, unknown> };
      const before = { ...asked.input };
      await Effect.runPromise(callback(asked));
      expect(asked.tool).toBe("shell");
      expect(asked.input).toEqual(before);
      expect(asserts).toEqual([]);
      expect(reroutedOf(ctx).has(Tool.CallID.make("call_shell_workdir_outside"))).toBe(false);
      memoriesOf(ctx).delete(Session.ID.make("ses_shell_workdir_outside"));
    });
  });

  test("a search with no workdir keeps its current reroute input", async () => {
    const bin = await makeBin(READY_BIN);
    const root = await projectRoot();
    await withBinary(bin, async () => {
      const ctx = hostContext("prj_shell_workdir", root);
      const { callback, asserts } = await captureGuard(undefined, undefined, ctx);
      const asked = toolEvent(
        "shell",
        { command: "rg -n decide src/policy.ts" },
        "ses_shell_workdir_none",
        "call_shell_workdir_none",
      ) as { tool: string; input: Record<string, unknown> };
      await Effect.runPromise(callback(asked));
      expect(asked.tool).toBe("spectre_search");
      expect(asked.input).toEqual({ pattern: "decide", path: "src/policy.ts" });
      expect(asserts.at(-1)).toEqual({ action: "read", resources: ["src/policy.ts"] });
      reroutedOf(ctx).delete(Tool.CallID.make("call_shell_workdir_none"));
      memoriesOf(ctx).delete(Session.ID.make("ses_shell_workdir_none"));
    });
  });
});
