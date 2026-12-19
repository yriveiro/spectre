import type { Plugin, Tool } from "@opencode/plugin/effect";
import { executeComments, Input, Output } from "./execute";

export { Input } from "./execute";

const DESCRIPTION = `Scan source files and directories to inventory code comments, docblocks, and lint or type suppressions.
Lexically extracts //, /* */, and # comments plus Python docstrings without failing on mid-edit syntax, classifying eslint-disable, biome-ignore, prettier-ignore, @ts-ignore, @ts-expect-error, @ts-nocheck, noqa, ruff, pylint, rubocop, shellcheck, and nolint directives as suppressions with paged file and line hits.`;

export const comments = (ctx: Plugin.Context): Tool.Info<typeof Input, typeof Output> => ({
  name: "comments",
  description: DESCRIPTION,
  input: Input,
  output: Output,
  options: { namespace: "spectre", codemode: { idempotent: true }, permission: "read" },
  execute: (input, context) => executeComments(ctx)(input, context),
});
