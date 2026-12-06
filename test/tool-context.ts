import { Tool } from "@opencode/plugin/effect";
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
    call: (name: string) => Effect.fail(new Tool.Error({ message: `the test context cannot call tool ${name}` })),
  },
});
