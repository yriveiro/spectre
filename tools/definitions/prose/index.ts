import type { Tool } from "@opencode/plugin/effect";
import { type Context, Effect } from "effect";
import { Input, Output, Prose } from "./service";

export { countWords, lint as lintProse } from "./rules";
export { appLayer as proseAppLayer, Input, Output, proseLayer } from "./service";

const DESCRIPTION = `Check Markdown prose against ASD-STE100 Simplified Technical English grammar rules and approved-word dictionaries.
Reports hard violations (semicolons, phrasal verbs, nominalizations, marketing adjectives, sentences over 25 words) and advisory findings (passive voice, present perfect) across .md, .mdx and .markdown files, plus optional lexical word rulings against a configured STE dictionary JSON export.`;

export const prose = (context: Context.Context<Prose>): Tool.Info<typeof Input, typeof Output> => ({
  name: "prose",
  description: DESCRIPTION,
  input: Input,
  output: Output,
  options: { namespace: "spectre", codemode: { idempotent: true }, permission: "read" },
  execute: (input) =>
    Effect.gen(function* () {
      const svc = yield* Prose;
      return yield* svc.execute(input);
    }).pipe(Effect.provideContext(context)),
});
