import { type Plugin, Tool } from "@opencode/plugin/effect";
import { type Context, Effect, Schema } from "effect";
import type { Process } from "#tools/process";
import type { BrainService } from "../brain";
import type { NocturnaService } from "../nocturna";
import type { PapercutsService } from "../papercuts";
import { Input, Output } from "./content";
import { Canvas, provideCanvas } from "./service";

export { canvasLayer } from "./service";

const DESCRIPTION = `Publish or update visual HTML pages, Mermaid diagrams, Markdown reports, dashboards, brain graphs, and PR reviews.
Use action "diff" to parse a pull request or local diff into review evidence, "publish" to create a visual OpenCode artifact URL, "update" to replace an art_ artifact, and "patch" to edit saved canvas state.
Content kinds cover "page" (with bundled d3.min.js), "report", "diagram", "pr", "board" dashboards, "brain" connectome graphs, "session" active-context DAGs, and "nocturna" for a Nocturna telemetry dashboard.`;

type Data = { readonly kind: "answer"; readonly output: Schema.Json };

const encodeOutput = Schema.encodeSync(Schema.toCodecJson(Output));
const decodeOutput = Schema.decodeUnknownSync(Schema.toCodecJson(Output));

export const canvases = (
  ctx: Plugin.Context,
  context?: Context.Context<Canvas | BrainService | Process | NocturnaService | PapercutsService>,
): Tool.Info<typeof Input, typeof Output> => ({
  name: "canvas",
  description: DESCRIPTION,
  input: Input,
  output: Output,
  options: { namespace: "spectre", codemode: true, permission: "canvas" },
  execute: Tool.durable<typeof Input.Type, typeof Output, Data>({
    start: (input, toolContext) =>
      provideCanvas(
        ctx,
        context,
        Effect.gen(function* () {
          const svc = yield* Canvas;
          const result = yield* svc.execute(input, toolContext);
          return { kind: "answer" as const, output: encodeOutput(result.output) };
        }),
      ),
    wait: (data) => Effect.succeed({ output: decodeOutput(data.output) }),
    cancel: () => Effect.void,
  }),
});
