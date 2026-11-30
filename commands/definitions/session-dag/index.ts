import { Skill } from "@opencode/plugin/effect";
import { promptCommand } from "../../definition";

const spec = {
  name: "session-dag",
  description: "publish or update an interactive DAG canvas for the current or named session",
  skills: [Skill.ID.make("canvas")],
};

export const sessionDag = (ctx: Parameters<typeof promptCommand>[0]) =>
  promptCommand(ctx, import.meta.dir, spec);
