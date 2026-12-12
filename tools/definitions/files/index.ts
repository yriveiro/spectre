import type { Plugin, Tool } from "@opencode/plugin/effect";
import { executeFiles, Input, Output } from "./execute";

export { Input } from "./execute";

const DESCRIPTION = `Read several project files in one call and return their text under a byte budget.
Use it inside Code Mode to snapshot JSON, Markdown, or log files before a script joins them, instead of one shell turn per file. Paths are relative to the project directory and a glob such as \`**/*.json\` expands. A path outside the project is skipped. Code files are skipped too, because the read tool and \`spectre_search\` own code exploration. The budget defaults to 65536 bytes across the call, so one call cannot dump a large tree into context.`;

export const files = (ctx: Plugin.Context): Tool.Info<typeof Input, typeof Output> => {
  const run = executeFiles(ctx);
  return {
    name: "files",
    description: DESCRIPTION,
    input: Input,
    output: Output,
    options: { namespace: "spectre", codemode: { idempotent: true }, permission: "read" },
    execute: (input, context) => run(input, context),
  };
};
