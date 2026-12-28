import type { Tool as CodeModeTool } from "@opencode/codemode";
import type { Plugin, Tool as PluginTool } from "@opencode/plugin/effect";
import { AbsolutePath } from "@opencode/schema/schema";
import { Context, Effect, Layer } from "effect";
import { brain, brainAppLayer } from "../../tools/definitions/brain";
import { canvases, canvasLayer } from "../../tools/definitions/canvas";
import { comments } from "../../tools/definitions/comments";
import { files } from "../../tools/definitions/files";
import { fleet } from "../../tools/definitions/fleet";
import { ghStack } from "../../tools/definitions/gh-stack";
import { goal, goalAppLayer } from "../../tools/definitions/goal";
import { historyAppLayer, historyTool } from "../../tools/definitions/history";
import { issues, issuesAppLayer } from "../../tools/definitions/issues";
import { nocturnaLayer, nocturnaTool } from "../../tools/definitions/nocturna";
import { papercuts, papercutsAppLayer } from "../../tools/definitions/papercuts";
import { pr, prAppLayer } from "../../tools/definitions/pr";
import { prose, proseLayer } from "../../tools/definitions/prose";
import { routing, routingAppLayer } from "../../tools/definitions/routing";
import { ripwire, search, searchAppLayer } from "../../tools/definitions/search";
import { skillsTool } from "../../tools/definitions/skills";
import { solidjs } from "../../tools/definitions/solidjs";
import { stack, stackAppLayer } from "../../tools/definitions/stack";
import { stackProfile } from "../../tools/definitions/stack-profile";
import { worktrees } from "../../tools/definitions/worktrees";

export type RegisteredTool = {
  readonly name: string;
  readonly description: string;
  readonly input?: CodeModeTool.SchemaType;
  readonly output?: CodeModeTool.SchemaType;
  readonly freeform?: unknown;
  readonly options?: PluginTool.Options;
};

export const TEST_DIRECTORY = AbsolutePath.make(process.cwd());

export const TEST_CONTEXT = {
  location: {
    directory: TEST_DIRECTORY,
    project: {
      id: "proj_test",
      directory: TEST_DIRECTORY,
      canonical: TEST_DIRECTORY,
    },
  },
} as unknown as Plugin.Context;

export const buildRegisteredTools = (
  ctx: Plugin.Context = TEST_CONTEXT,
): ReadonlyArray<RegisteredTool> =>
  Effect.runSync(
    Effect.scoped(
      Effect.gen(function* () {
        const brainContext = yield* Layer.build(brainAppLayer(ctx));
        const papercutsContext = yield* Layer.build(papercutsAppLayer(ctx));
        const nocturnaContext = yield* Layer.build(
          nocturnaLayer(ctx).pipe(Layer.provideMerge(Layer.succeedContext(papercutsContext))),
        );
        const canvasContext = Context.merge(
          brainContext,
          Context.merge(nocturnaContext, yield* Layer.build(canvasLayer(ctx))),
        );
        const searchContext = yield* Layer.build(searchAppLayer(ctx));
        const routingContext = yield* Layer.build(routingAppLayer(ctx));
        const proseContext = yield* Layer.build(
          proseLayer(ctx.location.directory).pipe(
            Layer.provideMerge(Layer.succeedContext(routingContext)),
          ),
        );
        const stackContext = yield* Layer.build(stackAppLayer(ctx.location.directory));
        const historyContext = yield* Layer.build(historyAppLayer(ctx.location.directory));

        const tools: ReadonlyArray<RegisteredTool> = [
          comments(ctx),
          files(ctx),
          ghStack(ctx),
          prose(proseContext),
          routing(ctx, routingContext),
          worktrees(ctx),
          stack(stackContext),
          stackProfile(ctx.location.directory),
          pr(ctx, yield* Layer.build(prAppLayer(ctx))),
          issues(ctx, yield* Layer.build(issuesAppLayer(ctx))),
          historyTool(historyContext),
          canvases(ctx, canvasContext),
          brain(ctx, brainContext),
          goal(ctx, yield* Layer.build(goalAppLayer(ctx))),
          fleet(ctx),
          solidjs(ctx.location.directory),
          search(ctx, searchContext),
          ripwire(ctx, searchContext),
          skillsTool(),
          nocturnaTool(ctx, Date.now, nocturnaContext),
          papercuts(ctx, papercutsContext),
        ];

        return tools;
      }),
    ),
  );
