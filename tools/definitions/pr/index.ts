import { type Plugin, Tool } from "@opencode/plugin/effect";
import { type Context, Effect, type Schema } from "effect";
import { cancelJob, type JobData, waitJob } from "#tools/jobs";
import type { Process } from "#tools/process";
import { DESCRIPTION, Input as InputSchema, Output as OutputSchema } from "./fields";
import { Pr, providePr } from "./service";

export type { Fields, Finding, Output } from "./fields";
export { appLayer as prAppLayer, prLayer } from "./service";

export const pr = (
  ctx: Plugin.Context,
  context?: Context.Context<Pr | Process>,
): Tool.Info<typeof InputSchema, typeof OutputSchema> => ({
  name: "pr",
  description: DESCRIPTION,
  input: InputSchema,
  output: OutputSchema,
  options: { namespace: "spectre", codemode: true, permission: "pr" },
  execute: Tool.durable<typeof InputSchema.Type, typeof OutputSchema, JobData<Schema.Json>>({
    start: (input, toolContext) =>
      providePr(
        ctx,
        context,
        Effect.gen(function* () {
          const svc = yield* Pr;
          return yield* svc.begin(input, toolContext);
        }),
      ),
    wait: (data) =>
      Effect.map(
        waitJob(data, (encoded) =>
          providePr(
            ctx,
            context,
            Effect.gen(function* () {
              const svc = yield* Pr;
              return yield* svc.work(encoded);
            }),
          ),
        ),
        (output) => ({ output }),
      ),
    cancel: (data) => cancelJob(data),
  }),
});
