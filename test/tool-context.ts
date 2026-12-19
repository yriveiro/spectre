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
type RegistryTool = Tool.Info & { readonly id: string };

const qualified = (name: string, namespace: string | undefined): string => {
  const normalized = name.replace(/[^a-zA-Z0-9_-]/g, "_");
  return namespace === undefined ? normalized : `${namespace}.${normalized}`;
};

const qualifiedName = (tool: Pick<Tool.Info, "name" | "options">): string =>
  qualified(tool.name, tool.options?.namespace);

const effectiveName = (name: string, namespace: string | undefined): string =>
  qualified(name, namespace).replaceAll(".", "_");

export const resolveHostTool = <T extends RegistryTool>(
  tools: ReadonlyArray<T>,
  name: string,
): T | undefined => {
  const byId = tools.find((one) => one.id === name);
  if (byId !== undefined) return byId;
  const candidate = tools.find((one) => one.id === name.replaceAll(".", "_"));
  if (candidate !== undefined && qualifiedName(candidate) === name) return candidate;
  return tools.find((one) => qualifiedName(one) === name);
};

export const hostContext = (
  ctx: Pick<Plugin.Context, "tool">,
  session: string,
  agent: string = "build",
  options?: { readonly reachable?: ReadonlyArray<RegistryTool> },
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
          const tools = options?.reachable ?? (yield* ctx.tool.list());
          const found = resolveHostTool(tools, name);
          if (found === undefined)
            return yield* Effect.fail(
              new Tool.Error({ message: `No tool named "${name}" is available to this call.` }),
            );
          return yield* found.execute(input, context as unknown as Tool.Context);
        }),
    },
  };
  return context as unknown as Tool.Context;
};

type ArtifactExecute = (
  input: unknown,
  context: Tool.Context,
) => Effect.Effect<unknown, Tool.Error>;

/**
 * A fake registry entry for one host artifact tool. It dies if a suite reaches
 * its `execute` directly, so only the route through `tool.call` can pass.
 */
export const artifactTool = (
  name: string,
  namespace = "opencode",
  execute?: ArtifactExecute,
): Tool.Info & { readonly id: string } =>
  ({
    id: effectiveName(name, namespace),
    name,
    description: "fake",
    input: {},
    options: { namespace },
    execute:
      execute ?? (() => Effect.die(new Error(`the registry execute for ${name} must not run`))),
  }) as unknown as Tool.Info & { readonly id: string };
