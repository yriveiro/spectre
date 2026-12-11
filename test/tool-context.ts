import { type Plugin, Tool } from "@opencode/plugin/effect";
import { Session } from "@opencode/schema/session";
import { Effect } from "effect";

/**
 * A `Tool.Context` for suites that call `execute` directly.
 *
 * `tool.call` fails instead of succeeding: a tool that reaches it is exercising a
 * nested call the suite never stubbed, and a silent success would hide that.
 */
export const toolContext = (session: string, id: string = "call_test"): Tool.Context => ({
  sessionID: Session.ID.make(session),
  agent: "build" as Tool.Context["agent"],
  messageID: "msg_test" as Tool.Context["messageID"],
  id: Tool.CallID.make(id),
  progress: () => Effect.void,
  tool: {
    call: (name: string) =>
      Effect.fail(new Tool.Error({ message: `the test context cannot call tool ${name}` })),
  },
});

/**
 * A `Tool.Context` whose `tool.call` runs an `opencode` registry tool by name,
 * as the host does. The registry entry supplies the result, so a suite keeps
 * one fixture for the tool's own `execute` and for a nested call through it.
 */
export const hostContext = (
  ctx: Pick<Plugin.Context, "tool">,
  session: string,
  agent: string = "build",
): Tool.Context => {
  const context = {
    sessionID: Session.ID.make(session),
    agent: agent as Tool.Context["agent"],
    messageID: "msg_test" as Tool.Context["messageID"],
    id: Tool.CallID.make("call_test"),
    progress: () => Effect.void,
    tool: {
      call: (name: string, input: unknown) =>
        Effect.gen(function* () {
          const tools = yield* ctx.tool.list();
          const found = tools.find(
            (one) => one.name === name && one.options?.namespace === "opencode",
          );
          if (found === undefined)
            return yield* Effect.fail(new Tool.Error({ message: `no tool named ${name}` }));
          return yield* found.execute(input, context as unknown as Tool.Context);
        }),
    },
  };
  return context as unknown as Tool.Context;
};

/**
 * A fake registry entry for one host artifact tool. It dies if a suite reaches
 * its `execute` directly, so only the route through `tool.call` can pass.
 */
export const artifactTool = (
  name: string,
  namespace = "opencode",
): Tool.Info & { readonly id: string } =>
  ({
    id: `opencode_${name}`,
    name,
    description: "fake",
    input: {},
    options: { namespace },
    execute: () => Effect.die(new Error(`the registry execute for ${name} must not run`)),
  }) as unknown as Tool.Info & { readonly id: string };
