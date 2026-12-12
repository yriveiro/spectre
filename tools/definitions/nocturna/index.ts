import type { Plugin, Tool } from "@opencode/plugin/effect";
import { type Context, Effect } from "effect";
import { durableTool, jsonCodec } from "#tools/jobs";
import type { PapercutsService } from "../papercuts";
import {
  Nocturna,
  NocturnaInput,
  NocturnaOutput,
  NocturnaPayload,
  payloadInput,
  provideNocturna,
} from "./service";
import { attachSkillTelemetry } from "./telemetry";

export {
  appLayer as nocturnaAppLayer,
  CollectedOutput,
  Nocturna as NocturnaService,
  NocturnaInput,
  NocturnaOutput,
  nocturnaLayer,
} from "./service";
export { attachSkillTelemetry };

const DESCRIPTION = `Collect, inspect, and watermark past OpenCode sessions for Nocturna audits over a rolling lookback window.
Uses ctx.session to digest root and subagent token spend, tool errors, retries, compactions, and loaded skills over the last 7 days by default, and tracks analyzed session updatedAt watermarks in ctx.storage so unchanged sessions are skipped until resumed.`;

const NOCTURNA_INFO = {
  name: "nocturna",
  description: DESCRIPTION,
  options: {
    namespace: "spectre",
    codemode: true,
    permission: "read",
  },
  input: NocturnaInput,
  output: NocturnaOutput,
};

export const nocturnaTool = (
  ctx: Plugin.Context,
  clock: () => number = Date.now,
  context?: Context.Context<Nocturna | PapercutsService>,
): Tool.Info<typeof NocturnaInput, typeof NocturnaOutput> =>
  durableTool(NOCTURNA_INFO, {
    codec: jsonCodec(NocturnaPayload),
    make: (input: typeof NocturnaInput.Type) => ({ input: payloadInput(input), now: clock() }),
    work: (payload: typeof NocturnaPayload.Type, toolContext: Tool.Context) =>
      provideNocturna(
        ctx,
        context,
        Effect.gen(function* () {
          const svc = yield* Nocturna;
          return yield* svc.run(payload, toolContext);
        }),
      ),
  });
