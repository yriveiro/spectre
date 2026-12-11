import type { Plugin, Tool } from "@opencode/plugin/effect";
import { type Context, Effect, Layer } from "effect";
import type { Process } from "#tools/process";
import { scopedFinalizer } from "#tools/scoped";
import { attachCatalogue, attachGuard } from "./apply";
import { CONTRACT, SearchInput, SearchOutput } from "./contract";
import { attachMeasure } from "./measure";
import { appLayer, provideSearch, Search } from "./service";

export { SearchInput, SearchOutput } from "./contract";
export { ripwire } from "./ripwire";
export { appLayer as searchAppLayer } from "./service";

export const search = (
  ctx: Plugin.Context,
  context?: Context.Context<Search | Process>,
): Tool.Info<typeof SearchInput, typeof SearchOutput> => ({
  name: "search",
  description: CONTRACT.search,
  input: SearchInput,
  output: SearchOutput,
  options: { namespace: "spectre", codemode: false, permission: "read" },
  execute: (input, toolContext) =>
    provideSearch(
      ctx,
      context,
      Effect.gen(function* () {
        const svc = yield* Search;
        return yield* svc.search(input, toolContext);
      }),
    ),
});

export const attachSearch = (
  ctx: Plugin.Context,
  context?: Context.Context<Search | Process>,
): Effect.Effect<void, never, import("effect").Scope.Scope> =>
  Effect.gen(function* () {
    yield* scopedFinalizer(ctx);
    const built = context ?? (yield* Layer.build(appLayer(ctx)));
    yield* attachCatalogue(ctx, built);
    yield* attachGuard(ctx, undefined, built);
    yield* attachMeasure(ctx, built);
  });
