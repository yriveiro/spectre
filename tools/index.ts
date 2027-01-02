import type { Plugin } from "@opencode/plugin/effect";
import { Context, Effect, Layer } from "effect";
import { attach, brain, brainAppLayer } from "./definitions/brain";
import { canvases, canvasLayer } from "./definitions/canvas";
import { comments } from "./definitions/comments";
import { files } from "./definitions/files";
import { fleet } from "./definitions/fleet";
import { ghStack } from "./definitions/gh-stack";
import { goal, goalAppLayer } from "./definitions/goal";
import { historyAppLayer, historyTool } from "./definitions/history";
import { issues, issuesAppLayer } from "./definitions/issues";
import { attachSkillTelemetry, nocturnaLayer, nocturnaTool } from "./definitions/nocturna";
import { papercuts, papercutsAppLayer } from "./definitions/papercuts";
import { pr, prAppLayer } from "./definitions/pr";
import { prose, proseLayer } from "./definitions/prose";
import { attachRoutingGuard, routing, routingAppLayer } from "./definitions/routing";
import { attachSearch, ripwire, search, searchAppLayer } from "./definitions/search";
import { skillsTool } from "./definitions/skills";
import { solidjs } from "./definitions/solidjs";
import { stack, stackAppLayer } from "./definitions/stack";
import { stackProfile } from "./definitions/stack-profile";
import { sessionReturn, worktrees } from "./definitions/worktrees";

export const NAMESPACE_DESCRIPTION =
  "Direct code search: spectre_search. Tools: worktrees (branch isolation, cleanup), pr (compose, open pull requests), stack (stacked PR merge order, blockers), ghStack (gh-stack extension local commands), stackProfile (workspace stack to skills, principles, oracles), issues (file findings, search, view, edit, comment, close, project status), routing (subagent model selection), brain (project memory: decisions, gotchas, lessons, constraints), fleet (local board validation, readiness, quality, rendering), history (file git blame, pickaxe rationale), goal (/goal loop contract, ledger), canvas (HTML, diagram, report, PR review artifacts), prose (ASD-STE100 grammar, dictionary check), comments (comment, lint/type suppression inventory), files (bounded multi-file read for Code Mode scripts), solidjs (Solid 1/2 detection, reactivity audit), ripwire (pre-landing quality-delta and test-gate check, session usage audit), skills (skill routing shortlist, search, list, preview), nocturna (rolling session audit digests, storage watermarks), papercuts (cross-project Spectre friction log, known workarounds).";

const register = (ctx: Plugin.Context) =>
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
    const listed = comments(ctx);
    const snapshot = files(ctx);
    const routingContext = yield* Layer.build(routingAppLayer(ctx));
    const said = prose(
      yield* Layer.build(
        proseLayer(ctx.location.directory).pipe(
          Layer.provideMerge(Layer.succeedContext(routingContext)),
        ),
      ),
    );
    const route = routing(ctx, routingContext);
    const trees = worktrees(ctx);
    const prs = stack(yield* Layer.build(stackAppLayer(ctx.location.directory)));
    const stackCli = ghStack(ctx);
    const profile = stackProfile(ctx.location.directory);
    const opening = pr(ctx, yield* Layer.build(prAppLayer(ctx)));
    const filed = issues(ctx, yield* Layer.build(issuesAppLayer(ctx)));
    const why = historyTool(yield* Layer.build(historyAppLayer(ctx.location.directory)));
    const pages = canvases(ctx, canvasContext);
    const memory = brain(ctx, brainContext);
    const loop = goal(ctx, yield* Layer.build(goalAppLayer(ctx)));
    const board = fleet(ctx);
    const solid = solidjs(ctx.location.directory);
    const found = search(ctx, searchContext);
    const checked = ripwire(ctx, searchContext);
    const catalog = skillsTool();
    const audits = nocturnaTool(ctx, Date.now, nocturnaContext);
    const cuts = papercuts(ctx, papercutsContext);

    yield* ctx.tool.transform((editor) => {
      editor.add(listed);
      editor.add(snapshot);
      editor.add(said);
      editor.add(route);
      editor.add(trees);
      editor.add(prs);
      editor.add(stackCli);
      editor.add(profile);
      editor.add(opening);
      editor.add(filed);
      editor.add(why);
      editor.add(pages);
      editor.add(memory);
      editor.add(loop);
      editor.add(board);
      editor.add(solid);
      editor.add(found);
      editor.add(checked);
      editor.add(catalog);
      editor.add(audits);
      editor.add(cuts);
      editor.namespace({
        name: "spectre",
        description: NAMESPACE_DESCRIPTION,
      });
    });

    yield* Effect.logInfo("Registered tools", {
      tools: [
        listed,
        snapshot,
        said,
        route,
        trees,
        prs,
        stackCli,
        profile,
        opening,
        filed,
        why,
        pages,
        memory,
        loop,
        board,
        solid,
        found,
        checked,
        catalog,
        audits,
        cuts,
      ].map((tool) => `${tool.options?.namespace}_${tool.name}`),
    });

    yield* sessionReturn(ctx);
    yield* attach(ctx, brainContext);
    yield* attachSearch(ctx, searchContext);
    yield* attachRoutingGuard(ctx, routingContext);
    yield* attachSkillTelemetry(ctx);
  });

export const update = (ctx: Plugin.Context) => register(ctx);
