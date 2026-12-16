import { describe, expect, test } from "bun:test";
import type { Plugin } from "@opencode/plugin/effect";
import { DateTime, Effect, Layer, Schema } from "effect";
import { brainAppLayer } from "#tools/definitions/brain";
import { canvases, canvasLayer } from "#tools/definitions/canvas";
import { nocturnaAppLayer } from "#tools/definitions/nocturna";

const canvasContext = (ctx: Plugin.Context, clock?: () => number) =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        return yield* Layer.build(
          Layer.mergeAll(
            canvasLayer(ctx, clock ?? Date.now),
            brainAppLayer(ctx),
            nocturnaAppLayer(ctx),
          ),
        );
      }),
    ),
  );

import { attachAssets } from "#tools/definitions/canvas/assets";
import { renderPlan } from "#tools/definitions/canvas/document";
import { sessionPlan } from "#tools/definitions/canvas/producers/session";
import {
  buildSessionDag,
  readSessionTree,
  type SessionDagPayload,
  type SessionTree,
} from "#tools/definitions/canvas/producers/session-graph";
import { verifyPlan } from "#tools/definitions/canvas/verify";

const composeSession = (payload: SessionDagPayload, d3: Parameters<typeof attachAssets>[2]) =>
  Effect.runPromise(
    Effect.gen(function* () {
      const plan = sessionPlan(payload);
      const files = { "index.html": renderPlan(plan) };
      const attached = yield* attachAssets(plan, files, d3);
      if (attached._tag === "Failure")
        return { ok: false as const, problem: attached.failure.diagnostics[0].message };
      const verified = verifyPlan(plan, attached.success.files, {
        notices: attached.success.notices,
        attached: attached.success.attached,
      });
      if (verified._tag === "Failure")
        return { ok: false as const, problem: verified.failure.diagnostics[0].message };
      return {
        ok: true as const,
        title: verified.success.title,
        files: verified.success.files,
        warnings: verified.success.warnings.map((one) => one.message),
      };
    }),
  );

import { allowPermission } from "../permission";
import { hostContext } from "../tool-context";

const rootId = "ses_root";
const epoch = Date.UTC(2026, 10, 30);
const clock = () => epoch + 10_000;
const info = (id: string, extra = {}) =>
  ({
    id,
    title: `Title of ${id}`,
    time: { created: DateTime.makeUnsafe(epoch), updated: DateTime.makeUnsafe(epoch + 1000) },
    ...extra,
  }) as SessionTree["info"];

const tree = (
  id: string,
  messages: ReadonlyArray<unknown>,
  children: ReadonlyArray<SessionTree> = [],
): SessionTree => ({
  info: info(id),
  messages: messages as SessionTree["messages"],
  children,
});

const tokens = { input: 10, output: 4, reasoning: 2, cache: { read: 20, write: 3 } };
const error = { type: "test", message: "Something failed" };
const user = (text = "First prompt") => ({
  type: "user",
  id: "msg_user",
  text,
  time: { created: new Date(epoch) },
});
const step = (extra = {}) => ({
  type: "assistant",
  id: "msg_step",
  agent: "spectre",
  model: { providerID: "provider", id: "model", variant: "high" },
  content: [],
  tokens,
  cost: 0.125,
  finish: "stop",
  time: {
    created: epoch + 100,
    completed: { epochMillis: epoch + 350 },
    firstToken: new Date(epoch + 140).toISOString(),
  },
  ...extra,
});

const call = (id: string, name: string, state: unknown) => ({
  type: "tool",
  id,
  name,
  state,
  time: { created: epoch + 200, completed: epoch + 300 },
});
const complete = (text: string, input = {}, metadata?: object) => ({
  status: "completed",
  input,
  metadata,
  content: [{ type: "text", text }],
});

const graphFixture = () =>
  tree(
    rootId,
    [
      user(),
      step({
        content: [
          { type: "text", text: "Answer" },
          { type: "reasoning", text: "x".repeat(5000) },
          call("read-1", "read", { status: "error", input: { file: "example" }, error }),
          call("child-1", "subagent", complete("ignore ses_wrong", {}, { sessionID: "ses_alpha" })),
          call("child-2", "subagent", complete("ignore ses_wrong", { sessionID: "ses_beta" })),
          call("child-3", "subagent", complete(`${"x".repeat(5000)} started ses_gamma`)),
        ],
      }),
      step({
        id: "msg_next",
        tokens: undefined,
        cost: undefined,
        error,
        retry: { attempt: 2, at: epoch + 400, error },
      }),
      {
        type: "compaction",
        id: "msg_compact",
        status: "completed",
        reason: "auto",
        summary: "Summary",
        tokens,
        cost: 0.25,
        time: { created: epoch + 450 },
      },
      {
        type: "compaction",
        id: "msg_failed_compact",
        status: "failed",
        reason: "manual",
        error,
        tokens,
        cost: 0.0625,
        time: { created: epoch + 600 },
      },
      {
        type: "shell",
        id: "msg_shell",
        command: "echo test",
        status: "exited",
        exit: 0,
        output: { output: "test" },
        time: { created: epoch + 650, completed: epoch + 680 },
      },
      { type: "idle", id: "msg_idle", outcome: "failed", error, time: { created: epoch + 700 } },
    ],
    [
      tree("ses_alpha", [user("Alpha"), step()]),
      tree("ses_beta", [user("Beta")], [tree("ses_nested", [user("Nested")])]),
      tree("ses_gamma", [user("Gamma")]),
      tree("ses_orphan", [user("Orphan")]),
    ],
  );

const dataOf = (html: string): SessionDagPayload => {
  const json = html.match(
    /<script id="session-dag-data" type="application\/json">([^<]*)<\/script>/,
  )?.[1];
  if (json === undefined) throw new Error("Missing session DAG payload");
  return JSON.parse(json);
};

describe("buildSessionDag", () => {
  test("fans out parallel calls and rejoins them at the next assistant step", () => {
    const dag = buildSessionDag(graphFixture(), clock);
    const id = (message: string) => `${rootId}:${message}`;
    const start = id("msg_step");
    const next = id("msg_next");
    expect(dag.edges).toContainEqual({ source: id("msg_user"), target: start, kind: "flow" });
    const calls = dag.edges.filter((edge) => edge.source === start && edge.kind === "call");
    expect(calls).toHaveLength(4);
    for (const { target } of calls) {
      expect(dag.nodes.find((node) => node.id === target)?.rank).toBe(2);
      expect(dag.edges).toContainEqual({ source: target, target: next, kind: "return" });
    }
    const answer = dag.nodes.find((node) => node.id === start);
    expect(answer).toMatchObject({
      kind: "step",
      rank: 1,
      stepIndex: 1,
      model: "provider/model#high",
      toolCount: 4,
      createdAt: epoch + 100,
      completedAt: epoch + 350,
      durationMs: 250,
      ttftMs: 40,
      tokens: {
        input: 10,
        output: 4,
        reasoning: 2,
        cacheRead: 20,
        cacheWrite: 3,
        total: 39,
        newTokens: 16,
        cachedTokens: 23,
      },
    });
    if (answer?.kind !== "step") throw new Error("Missing step");
    expect(answer.reasoning.length).toBeLessThanOrEqual(4000);
    expect(answer.reasoning).toEndWith("… [truncated]");
    expect(dag.nodes.find((node) => node.id === next)).toMatchObject({
      rank: 3,
      stepIndex: 2,
      error: error.message,
      retry: { attempt: 2, at: epoch + 400 },
    });
    expect(dag.nodes.find((node) => node.id === id("msg_shell"))).toMatchObject({
      kind: "shell",
      output: "test",
      exit: 0,
      durationMs: 30,
    });
  });

  test("links observed launches by metadata or output and keeps unmatched child lanes", () => {
    const dag = buildSessionDag(graphFixture(), clock);
    for (const [index, child] of ["ses_alpha", "ses_beta", "ses_gamma"].entries()) {
      const source = `${rootId}:msg_step:call:${index + 1}`;
      expect(dag.nodes.find((node) => node.id === source)).toMatchObject({
        kind: "subagent",
        childSessionId: child,
        childTitle: `Title of ${child}`,
      });
    }
    expect(dag.edges.filter((edge) => edge.kind === "spawn")).toEqual([
      { source: `${rootId}:msg_step:call:1`, target: "ses_alpha:msg_user", kind: "spawn" },
      { source: `${rootId}:msg_step:call:3`, target: "ses_gamma:msg_user", kind: "spawn" },
    ]);
    expect(dag.lanes.find((lane) => lane.id === "ses_orphan")?.parentId).toBe(rootId);
    expect(dag.lanes.find((lane) => lane.id === "ses_nested")?.parentId).toBe("ses_beta");
  });

  test("links a launch but not a follow-up to the same child or a lowercase metadata alias", () => {
    const dag = buildSessionDag(
      tree(
        rootId,
        [
          step({
            content: [
              call("launch", "subagent", complete("started", {}, { sessionID: "ses_child" })),
            ],
          }),
          step({
            id: "msg_follow",
            content: [
              call(
                "follow",
                "subagent",
                complete("steered", { sessionID: "ses_child" }, { sessionID: "ses_child" }),
              ),
            ],
          }),
          step({
            id: "msg_alias",
            content: [
              call("alias", "subagent", complete("started", {}, { sessionId: "ses_alias" })),
            ],
          }),
        ],
        [tree("ses_child", [user()]), tree("ses_alias", [user()])],
      ),
      clock,
    );
    expect(dag.edges.filter((edge) => edge.kind === "spawn")).toEqual([
      { source: `${rootId}:msg_step:call:0`, target: "ses_child:msg_user", kind: "spawn" },
    ]);
    expect(dag.nodes.find((node) => node.id === `${rootId}:msg_follow:call:0`)).toMatchObject({
      kind: "subagent",
      childSessionId: "ses_child",
      isLaunch: false,
    });
    expect(dag.nodes.find((node) => node.id === `${rootId}:msg_alias:call:0`)).toMatchObject({
      kind: "subagent",
      childSessionId: undefined,
    });
  });

  test("counts billed compactions and errors but takes latest tokens only from root assistant steps", () => {
    const dag = buildSessionDag(graphFixture(), clock);
    expect(dag.summary).toEqual({
      steps: 2,
      totalSteps: 3,
      tools: 4,
      subagents: 5,
      errors: 4,
      latestNewTokens: 16,
      latestCachedTokens: 23,
      latestTotalTokens: 39,
      totalTokens: 156,
      totalCost: 0.5625,
      durationMs: 1000,
    });
    expect(dag.nodes.find((node) => node.messageId === "msg_compact")).toMatchObject({
      kind: "compaction",
      reason: "auto",
      status: "completed",
      summary: "Summary",
      cost: 0.25,
    });
    expect(dag.nodes.find((node) => node.messageId === "msg_failed_compact")).toMatchObject({
      kind: "compaction",
      reason: "manual",
      status: "failed",
      error: error.message,
    });
  });

  test("handles an empty or running context and ignores invalid timestamps", () => {
    const empty = tree(rootId, []);
    expect(buildSessionDag(empty, clock)).toMatchObject({
      nodes: [],
      edges: [],
      summary: { steps: 0, totalCost: 0, latestTotalTokens: 0 },
    });
    const running = {
      ...tree(rootId, [
        step({ time: { created: "invalid", completed: new Date(NaN), firstToken: Infinity } }),
      ]),
      info: info(rootId, { time: { created: epoch, updated: epoch + 100, busy: epoch + 100 } }),
    };
    const dag = buildSessionDag(running, clock);
    expect(dag.summary.durationMs).toBe(10_000);
    expect(dag.nodes[0]?.createdAt).toBeUndefined();
    expect(dag.nodes[0]?.durationMs).toBeUndefined();
  });

  test.each([
    ["exited", 7, 1],
    ["exited", 0, 0],
    ["exited", undefined, 0],
    ["timeout", undefined, 1],
    ["killed", undefined, 1],
    ["running", undefined, 0],
  ] as const)("counts shell status %s with exit %s as %s errors", (status, exit, expected) => {
    const dag = buildSessionDag(
      tree(rootId, [
        {
          type: "shell",
          id: "msg_command",
          command: "example",
          status,
          exit,
          time: { created: epoch },
        },
      ]),
      clock,
    );
    expect(dag.summary.errors).toBe(expected);
    expect(dag.lanes[0]?.errorCount).toBe(expected);
  });
});

describe("readSessionTree", () => {
  test("loads descendants in list order and skips failed reads and cycles", async () => {
    const contextualized: string[] = [];
    const listed: unknown[] = [];
    const ctx = {
      session: {
        get: () => Effect.succeed(info(rootId)),
        context: ({ sessionID }: { sessionID: string }) => {
          contextualized.push(sessionID);
          return sessionID === "ses_missing" ? Effect.fail("missing") : Effect.succeed([user()]);
        },
        list: (input: { parentID: string }) => {
          listed.push(input);
          if (input.parentID === "ses_second") return Effect.fail("could not list descendants");
          return Effect.succeed({
            data:
              input.parentID === rootId
                ? [info("ses_first"), info("ses_missing"), info("ses_second")]
                : [info(rootId), info("ses_first")],
            cursor: input.parentID === rootId ? { next: "next-page" } : {},
          });
        },
      },
    } as unknown as Plugin.Context;
    const read = await Effect.runPromise(readSessionTree(ctx, rootId, true));
    if (read._tag !== "Success") throw new Error(read.failure.diagnostics[0].message);
    const childIds: string[] = read.success.children.map((child) => child.info.id);
    expect(childIds).toEqual(["ses_first", "ses_second"]);
    expect(contextualized).toEqual([rootId, "ses_first", "ses_missing", "ses_second"]);
    expect(listed[0]).toEqual({ parentID: rootId, order: "asc", limit: 100 });
    expect(buildSessionDag(read.success, clock).warnings).toEqual([
      `More than one page of children exists for ${rootId}; only the first page was checked.`,
      "Could not read child session ses_missing.",
      "Could not list children of ses_second.",
    ]);

    listed.length = 0;
    expect(await Effect.runPromise(readSessionTree(ctx, rootId, false))).toMatchObject({
      _tag: "Success",
      success: { children: [], warnings: [] },
    });
    expect(listed).toEqual([]);
  });

  test("limits depth to four descendants and total attempts to forty sessions", async () => {
    let fanOut = false;
    let reads = 0;
    const ctx = {
      session: {
        get: () => Effect.succeed(info(rootId)),
        context: () => {
          reads++;
          return Effect.succeed([]);
        },
        list: ({ parentID }: { parentID: string }) =>
          Effect.succeed({
            data: fanOut
              ? Array.from({ length: 60 }, (_, i) => info(`ses_${i}`))
              : [info(`${parentID}C`)],
          }),
      },
    } as unknown as Plugin.Context;
    const deep = await Effect.runPromise(readSessionTree(ctx, rootId, true));
    if (deep._tag !== "Success") throw new Error(deep.failure.diagnostics[0].message);
    expect(buildSessionDag(deep.success, clock).lanes).toHaveLength(5);
    expect(deep.success.warnings).toContain("Descendants beyond depth 4 were not checked.");
    expect(reads).toBe(5);
    fanOut = true;
    reads = 0;
    const wide = await Effect.runPromise(readSessionTree(ctx, rootId, true));
    if (wide._tag !== "Success") throw new Error(wide.failure.diagnostics[0].message);
    expect(buildSessionDag(wide.success, clock).lanes).toHaveLength(40);
    expect(wide.success.warnings).toContain(
      "The 40-session read limit was reached; more descendants may exist.",
    );
    expect(reads).toBe(40);
  });

  test("returns a refusal for missing session methods or root context failure", async () => {
    const noSession = {} as Plugin.Context;
    const failingRoot = {
      session: {
        get: () => Effect.succeed(info(rootId)),
        context: () => Effect.fail(new Error("internal failure")),
      },
    } as unknown as Plugin.Context;
    expect(await Effect.runPromise(readSessionTree(noSession, rootId, true))).toMatchObject({
      _tag: "Failure",
      failure: {
        diagnostics: [
          {
            code: "canvas/session-unavailable",
            message: "This OpenCode host cannot read session info and context.",
          },
        ],
      },
    });
    expect(await Effect.runPromise(readSessionTree(failingRoot, rootId, true))).toMatchObject({
      _tag: "Failure",
      failure: {
        diagnostics: [
          {
            code: "canvas/session-unavailable",
            message: `Could not read context for session ${rootId}.`,
          },
        ],
      },
    });
  });
});

describe("composeSession", () => {
  test("embeds safe JSON, uses local D3, and ships controls and a syntactically valid client", async () => {
    const hostile = '</script><img src="https://example.test/a">&\u2028\u2029';
    const payload = buildSessionDag(
      { ...tree(rootId, [user(hostile)]), info: info(rootId, { title: hostile }) },
      clock,
    );
    const composed = await composeSession(payload, () =>
      Effect.succeed({
        ok: true as const,
        value: { version: "7.9.0", content: "/* bundled d3 */" },
      }),
    );
    if (!composed.ok) throw new Error(composed.problem);
    const html = composed.files["index.html"] ?? "";
    expect(composed.files["vendor/d3.min.js"]).toBe("/* bundled d3 */");
    expect(html).toStartWith("<!doctype html>");
    expect(html).not.toContain(hostile);
    expect(html).not.toContain("<img");
    expect(dataOf(html).nodes[0]).toMatchObject({ kind: "prompt", text: hostile });
    expect(dataOf(html).title).toBe(hostile.trim());
    expect(html).toContain('src="vendor/d3.min.js"');
    for (const id of ["color-by", "search", "inspector", "subagents", "fit", "zoom-in", "zoom-out"])
      expect(html).toContain(`id="${id}"`);
    expect(composed.warnings).toContain("attached the installed d3 7.9.0 at vendor/d3.min.js");
    expect(html).not.toContain("String.raw");
    expect(html).not.toContain("/* pending extraction */");
    const client = html.match(/<script>([\s\S]+?)<\/script>/)?.[1];
    if (client === undefined) throw new Error("Missing client");
    expect(() => new Function(client)).not.toThrow();
    expect(client).toMatch(/d3\s*\.zoom\(\)/);
    expect(client).not.toContain("forceSimulation");
    expect(client).not.toContain("data:text/javascript");
    expect(client).not.toContain("`");
  });

  test("refuses if the local D3 bundle is unavailable", async () => {
    expect(
      await composeSession(buildSessionDag(tree(rootId, []), clock), () =>
        Effect.succeed({ ok: false as const, problem: "no D3" }),
      ),
    ).toEqual({ ok: false, problem: "no D3" });
  });

  test("publishes partial-tree warnings in the banner and tool warnings", async () => {
    const warning = "Could not read child session ses_missing.";
    const dag = buildSessionDag({ ...tree(rootId, []), warnings: [warning] }, clock);
    const composed = await composeSession(dag, () =>
      Effect.succeed({ ok: true as const, value: { version: "7.9.0", content: "/* D3 */" } }),
    );
    if (!composed.ok) throw new Error(composed.problem);
    expect(composed.warnings).toContain(warning);
    expect(composed.files["index.html"]).toContain(
      `<summary>Partial session tree</summary><p>${warning}</p>`,
    );
    expect(composed.files["index.html"]).toContain("Loaded lanes");
  });
});

const artifactDefaults = {
  entry: "index.html",
  time: { created: epoch, updated: epoch },
};

const artifactInfo = (id: string, title: string, provider = "local") => ({
  ...artifactDefaults,
  id,
  title,
  provider,
  url: `/artifacts/${id}/view/`,
});

const artifactTool = <A, B>(
  action: "create" | "read" | "update",
  execute: (input: A) => Effect.Effect<B>,
) => ({
  id: `opencode_artifact_${action}`,
  name: `artifact_${action}`,
  options: { namespace: "opencode", codemode: true },
  execute,
});

const readTarget = (provider: string) =>
  artifactTool("read", ({ id }: { id: string }) =>
    Effect.succeed({
      output: {
        info: artifactInfo(id, "Existing", provider),
        files: { "index.html": "Old" },
        omitted: {},
        source: "live",
      },
    }),
  );

describe("canvas session dispatch", () => {
  test("publishes the calling session by default and updates a named session without patch state", async () => {
    const seen: string[] = [];
    const writes: Array<{ title: string; id?: string; files: Record<string, string> }> = [];
    const write = (input: (typeof writes)[number]) => {
      writes.push(input);
      return Effect.succeed({ output: artifactInfo(input.id ?? "art_session", input.title) });
    };
    const tools = [
      artifactTool("create", write),
      artifactTool("update", write),
      readTarget("local"),
    ];
    const ctx = {
      permission: allowPermission(),
      location: { project: { directory: "/workspace" } },
      tool: { list: () => Effect.succeed(tools) },
      session: {
        get: ({ sessionID }: { sessionID: string }) => Effect.succeed(info(sessionID)),
        context: ({ sessionID }: { sessionID: string }) => {
          seen.push(sessionID);
          return Effect.succeed([user()]);
        },
        list: ({ parentID }: { parentID: string }) =>
          Effect.succeed({ data: parentID === rootId ? [info("ses_child")] : [] }),
      },
    } as unknown as Plugin.Context;
    const context = hostContext(ctx, rootId);
    const tool = canvases(ctx, await canvasContext(ctx, clock));
    const decode = Schema.decodeUnknownSync(tool.input);
    const publish = await Effect.runPromise(
      tool.execute(decode({ action: "publish", content: { kind: "session" } }), context),
    );
    expect(publish.output).toMatchObject({
      status: "published",
      id: "art_session",
      title: `Title of ${rootId} · Session DAG`,
    });
    const replaced = await Effect.runPromise(
      tool.execute(
        decode({
          action: "update",
          id: "art_existing",
          content: { kind: "session", sessionID: "ses_named", includeChildren: false },
        }),
        context,
      ),
    );
    expect(replaced.output).toMatchObject({
      status: "published",
      id: "art_existing",
      title: "Title of ses_named · Session DAG",
    });
    expect(seen).toEqual([rootId, "ses_child", "ses_named"]);
    expect(writes).toHaveLength(2);
    for (const write of writes)
      expect(Object.keys(write.files).sort()).toEqual(["index.html", "vendor/d3.min.js"]);
    expect(dataOf(writes[0]?.files["index.html"] ?? "").lanes).toHaveLength(2);
    expect(dataOf(writes[1]?.files["index.html"] ?? "").sessionID).toBe("ses_named");
  });

  test("refuses a Console target before reading the session or sending replacement files", async () => {
    let updateCalls = 0;
    let sessionReads = 0;
    const tools = [
      readTarget("console"),
      artifactTool("update", () =>
        Effect.sync(() => {
          updateCalls++;
        }),
      ),
    ];
    const ctx = {
      permission: allowPermission(),
      tool: { list: () => Effect.succeed(tools) },
      session: {
        get: () =>
          Effect.sync(() => {
            sessionReads++;
            return info(rootId);
          }),
        context: () => Effect.succeed([user()]),
      },
    } as unknown as Plugin.Context;
    const result = await Effect.runPromise(
      canvases(ctx, await canvasContext(ctx, clock)).execute(
        { action: "update", id: "art_remote", content: { kind: "session" } },
        hostContext(ctx, rootId),
      ),
    );
    expect(result.output).toMatchObject({
      status: "refused",
      problem: "Session DAGs can only update local artifacts.",
    });
    expect(updateCalls).toBe(0);
    expect(sessionReads).toBe(0);
  });
});
