import type { Plugin } from "@opencode/plugin/effect";
import { Cause, DateTime, Effect } from "effect";
import { diagnostic, fail, type Outcome, succeed } from "../problem";

type SessionDomain = Plugin.Context["session"];
type SessionID = Parameters<SessionDomain["get"]>[0]["sessionID"];
type SessionInfo = Effect.Success<ReturnType<SessionDomain["get"]>>;
type SessionMessage = Effect.Success<ReturnType<SessionDomain["context"]>>[number];
type Assistant = Extract<SessionMessage, { type: "assistant" }>;
type ToolPart = Extract<Assistant["content"][number], { type: "tool" }>;
type Tokens = NonNullable<Assistant["tokens"]>;

export type SessionTree = {
  readonly info: SessionInfo;
  readonly messages: ReadonlyArray<SessionMessage>;
  readonly children: ReadonlyArray<SessionTree>;
  readonly warnings?: ReadonlyArray<string>;
};

const MAX_DEPTH = 4;
const MAX_SESSIONS = 40;
const DEPTH_WARNING = `Descendants beyond depth ${MAX_DEPTH} were not checked.`;
const SESSION_LIMIT_WARNING = `The ${MAX_SESSIONS}-session read limit was reached; more descendants may exist.`;

const optionalRead = <A, E>(read: () => Effect.Effect<A, E>) =>
  Effect.matchCauseEffect(Effect.suspend(read), {
    onSuccess: Effect.succeed,
    onFailure: (cause) =>
      Cause.hasInterrupts(cause) ? Effect.interrupt : Effect.succeed(undefined),
  });

type SessionRead = {
  readonly session: SessionDomain;
  readonly includeChildren: boolean;
  readonly visited: Set<string>;
  readonly warnings: Set<string>;
};

const listChildren = (read: SessionRead, parentID: SessionID, depth: number) =>
  Effect.gen(function* () {
    const { session, visited, includeChildren, warnings } = read;
    if (!includeChildren) return [];
    if (typeof session.list !== "function") {
      warnings.add("This OpenCode host cannot list child sessions.");
      return [];
    }
    if (depth >= MAX_DEPTH) {
      warnings.add(DEPTH_WARNING);
      return [];
    }
    if (visited.size >= MAX_SESSIONS) {
      warnings.add(SESSION_LIMIT_WARNING);
      return [];
    }
    const listed = yield* optionalRead(() => session.list({ parentID, order: "asc", limit: 100 }));
    if (listed === undefined) {
      warnings.add(`Could not list children of ${parentID}.`);
      return [];
    }
    if (listed.cursor?.next !== undefined)
      warnings.add(
        `More than one page of children exists for ${parentID}; only the first page was checked.`,
      );
    return listed.data;
  });

const loadChildren = (read: SessionRead, parentID: SessionID, depth: number) =>
  Effect.gen(function* () {
    const listed = yield* listChildren(read, parentID, depth);
    const children: SessionTree[] = [];
    for (const child of listed) {
      if (read.visited.has(child.id)) continue;
      if (read.visited.size >= MAX_SESSIONS) {
        read.warnings.add(SESSION_LIMIT_WARNING);
        break;
      }
      const subtree = yield* loadSession(read, child, depth + 1);
      if (subtree === undefined) read.warnings.add(`Could not read child session ${child.id}.`);
      else children.push(subtree);
    }
    return children;
  });

const loadSession = (
  read: SessionRead,
  info: SessionInfo,
  depth: number,
): Effect.Effect<SessionTree | undefined> =>
  Effect.gen(function* () {
    read.visited.add(info.id);
    const messages = yield* optionalRead(() => read.session.context({ sessionID: info.id }));
    if (messages === undefined) return undefined;
    const children = yield* loadChildren(read, info.id, depth);
    return { info, messages, children };
  });

export const readSessionTree = (
  ctx: Pick<Plugin.Context, "session">,
  sessionID: string,
  includeChildren: boolean,
): Effect.Effect<Outcome<SessionTree>> =>
  Effect.gen(function* () {
    const session = ctx.session;
    if (typeof session?.get !== "function" || typeof session?.context !== "function") {
      return fail(
        diagnostic(
          "canvas/session-unavailable",
          "This OpenCode host cannot read session info and context.",
        ),
      );
    }
    if (!sessionID.startsWith("ses_")) {
      return fail(
        diagnostic("canvas/session-unavailable", "The session ID must start with `ses_`."),
      );
    }
    const root = yield* optionalRead(() => session.get({ sessionID: sessionID as SessionID }));
    if (root === undefined)
      return fail(diagnostic("canvas/session-unavailable", `Could not read session ${sessionID}.`));

    const warnings = new Set<string>();
    const tree = yield* loadSession(
      { session, includeChildren, visited: new Set(), warnings },
      root,
      0,
    );
    return tree === undefined
      ? fail(
          diagnostic(
            "canvas/session-unavailable",
            `Could not read context for session ${sessionID}.`,
          ),
        )
      : succeed({ ...tree, warnings: [...warnings] });
  });

type TokenCounts = {
  readonly input: number;
  readonly output: number;
  readonly reasoning: number;
  readonly cacheRead: number;
  readonly cacheWrite: number;
  readonly total: number;
  readonly newTokens: number;
  readonly cachedTokens: number;
};

type NodeBase = {
  readonly id: string;
  readonly messageId: string;
  readonly laneId: string;
  readonly rank: number;
  readonly createdAt?: number;
  readonly completedAt?: number;
  readonly durationMs?: number;
};

type ToolNode = {
  readonly toolName: string;
  readonly callId: string;
  readonly status: ToolPart["state"]["status"];
  readonly input?: string;
  readonly output?: string;
  readonly error?: string;
};

export type SessionDagNode = NodeBase &
  (
    | {
        readonly kind: "prompt";
        readonly subtype: "user" | "synthetic" | "system" | "skill";
        readonly text: string;
        readonly filesCount: number;
        readonly skills: ReadonlyArray<string>;
      }
    | {
        readonly kind: "step";
        readonly stepIndex: number;
        readonly agent: string;
        readonly model: string;
        readonly finish?: string;
        readonly tokens?: TokenCounts;
        readonly cost?: number;
        readonly ttftMs?: number;
        readonly text: string;
        readonly reasoning: string;
        readonly toolCount: number;
        readonly error?: string;
        readonly retry?: {
          readonly attempt: number;
          readonly at?: number;
          readonly error?: string;
        };
      }
    | ({ readonly kind: "tool" } & ToolNode)
    | ({
        readonly kind: "subagent";
        readonly isLaunch: boolean;
        readonly childSessionId?: string;
        readonly childTitle?: string;
      } & ToolNode)
    | {
        readonly kind: "compaction";
        readonly status: "running" | "completed" | "failed";
        readonly reason: string;
        readonly tokens?: TokenCounts;
        readonly cost?: number;
        readonly summary?: string;
        readonly error?: string;
      }
    | { readonly kind: "idle"; readonly outcome: string; readonly error?: string }
    | {
        readonly kind: "shell";
        readonly command: string;
        readonly status: string;
        readonly failed: boolean;
        readonly exit?: number;
        readonly output?: string;
      }
  );

export type SessionDagEdge = {
  readonly source: string;
  readonly target: string;
  readonly kind: "flow" | "call" | "return" | "spawn";
};

export type SessionLane = {
  readonly id: string;
  readonly title: string;
  readonly parentId?: string;
  readonly firstNodeId?: string;
  readonly steps: number;
  readonly tools: number;
  readonly errorCount: number;
  readonly totalTokens: number;
  readonly totalCost: number;
};

export type SessionDagPayload = {
  readonly sessionID: string;
  readonly title: string;
  readonly warnings: ReadonlyArray<string>;
  readonly summary: {
    readonly steps: number;
    readonly totalSteps: number;
    readonly tools: number;
    readonly subagents: number;
    readonly errors: number;
    readonly latestNewTokens: number;
    readonly latestCachedTokens: number;
    readonly latestTotalTokens: number;
    readonly totalTokens: number;
    readonly totalCost: number;
    readonly durationMs: number;
  };
  readonly lanes: ReadonlyArray<SessionLane>;
  readonly nodes: ReadonlyArray<SessionDagNode>;
  readonly edges: ReadonlyArray<SessionDagEdge>;
};

type Timestamp =
  | number
  | Date
  | DateTime.DateTime
  | { readonly epochMillis: number }
  | string
  | undefined;

const toMillis = (time: Timestamp): number | undefined => {
  const ms =
    time instanceof Date
      ? time.getTime()
      : DateTime.isDateTime(time)
        ? DateTime.toEpochMillis(time)
        : typeof time === "object"
          ? time.epochMillis
          : typeof time === "string"
            ? Date.parse(time)
            : time;
  return ms !== undefined && Number.isFinite(ms) ? ms : undefined;
};

const elapsed = (start?: number, end?: number): number | undefined =>
  start === undefined || end === undefined ? undefined : Math.max(0, end - start);

const timings = (time: { readonly created: Timestamp; readonly completed?: Timestamp }) => {
  const createdAt = toMillis(time.created);
  const completedAt = toMillis(time.completed);
  return { createdAt, completedAt, durationMs: elapsed(createdAt, completedAt) };
};

const tokenCounts = ({ input, output, reasoning, cache }: Tokens): TokenCounts => {
  const newTokens = input + output + reasoning;
  const cachedTokens = cache.read + cache.write;
  return {
    input,
    output,
    reasoning,
    cacheRead: cache.read,
    cacheWrite: cache.write,
    total: newTokens + cachedTokens,
    newTokens,
    cachedTokens,
  };
};

const TEXT_LIMIT = 4000;
const TRUNCATED = "… [truncated]";
const clip = (text: string): string =>
  text.length <= TEXT_LIMIT ? text : text.slice(0, TEXT_LIMIT - TRUNCATED.length) + TRUNCATED;

const inputText = (value: ToolPart["state"]["input"]): string | undefined => {
  if (typeof value === "string") return clip(value);
  try {
    return clip(JSON.stringify(value, null, 2));
  } catch {
    return undefined;
  }
};

const titleOf = ({ id, title }: SessionInfo) => clip(title?.trim() || id);
const sessionHint = (value: unknown): string | undefined =>
  typeof value === "string" && value.startsWith("ses_") ? value : undefined;

const toolNode = (
  part: ToolPart,
  base: NodeBase,
  childTitles: ReadonlyMap<string, string>,
): SessionDagNode => {
  const { state } = part;
  const output =
    "content" in state
      ? state.content
          ?.map((item) => (item.type === "text" ? item.text : `[File: ${item.name ?? item.mime}]`))
          .join("\n")
      : undefined;
  const common = {
    ...base,
    ...timings(part.time),
    toolName: part.name,
    callId: part.id,
    status: state.status,
    input: inputText(state.input),
    output: output === undefined ? undefined : clip(output),
    error: state.status === "error" ? clip(state.error.message) : undefined,
  };
  if (part.name !== "subagent") return { ...common, kind: "tool" };

  const metadata = "metadata" in state ? state.metadata : undefined;
  const requestedSession = state.status === "streaming" ? undefined : state.input.sessionID;
  const childSessionId =
    sessionHint(metadata?.sessionID) ??
    sessionHint(requestedSession) ??
    output?.match(/ses_[A-Za-z0-9]+/)?.[0];
  return {
    ...common,
    kind: "subagent",
    isLaunch: state.status !== "streaming" && requestedSession === undefined,
    childSessionId,
    childTitle: childSessionId === undefined ? undefined : childTitles.get(childSessionId),
  };
};

type MessageNode = Exclude<SessionDagNode, { kind: "tool" | "subagent" }>;

const promptNode = (
  msg: Extract<SessionMessage, { type: "user" | "synthetic" | "system" | "skill" }>,
  base: NodeBase,
): MessageNode => ({
  ...base,
  kind: "prompt",
  subtype: msg.type,
  text: clip(msg.text),
  filesCount: msg.type === "user" ? (msg.files?.length ?? 0) : 0,
  skills:
    msg.type === "user"
      ? (msg.skills?.map((skill) => clip(skill.name)) ?? [])
      : msg.type === "skill"
        ? [clip(msg.name)]
        : [],
});

const assistantText = (content: Assistant["content"]) => {
  const parts = { text: [] as string[], reasoning: [] as string[] };
  for (const part of content) {
    if (part.type !== "tool") parts[part.type].push(part.text);
  }
  return { text: clip(parts.text.join("\n")), reasoning: clip(parts.reasoning.join("\n")) };
};

const errorText = (error?: { readonly message: string }) =>
  error === undefined ? undefined : clip(error.message);

const usageOf = (tokens?: Tokens) => (tokens === undefined ? undefined : tokenCounts(tokens));

const stepNode = (
  msg: Assistant,
  base: NodeBase,
  stepIndex: number,
  toolCount: number,
): MessageNode => {
  const { providerID, id, variant } = msg.model;
  return {
    ...base,
    kind: "step",
    stepIndex,
    agent: msg.agent,
    model: `${providerID}/${id}${variant === undefined ? "" : `#${variant}`}`,
    finish: msg.finish,
    tokens: usageOf(msg.tokens),
    cost: msg.cost,
    ttftMs: elapsed(base.createdAt, toMillis(msg.time.firstToken)),
    ...assistantText(msg.content),
    toolCount,
    error: errorText(msg.error),
    retry:
      msg.retry === undefined
        ? undefined
        : {
            attempt: msg.retry.attempt,
            at: toMillis(msg.retry.at),
            error: errorText(msg.retry.error),
          },
  };
};

const compactionNode = (
  msg: Extract<SessionMessage, { type: "compaction" }>,
  base: NodeBase,
): MessageNode => ({
  ...base,
  kind: "compaction",
  status: msg.status,
  reason: msg.reason,
  tokens: "tokens" in msg ? usageOf(msg.tokens) : undefined,
  cost: "cost" in msg ? msg.cost : undefined,
  summary: "summary" in msg ? clip(msg.summary) : undefined,
  error: msg.status === "failed" ? errorText(msg.error) : undefined,
});

const shellNode = (
  msg: Extract<SessionMessage, { type: "shell" }>,
  base: NodeBase,
): MessageNode => ({
  ...base,
  kind: "shell",
  command: clip(msg.command),
  status: msg.status,
  failed:
    msg.status === "timeout" ||
    msg.status === "killed" ||
    (msg.status === "exited" && msg.exit !== undefined && msg.exit !== 0),
  exit: msg.exit,
  output: msg.output === undefined ? undefined : clip(msg.output.output),
});

const messageNode = (
  msg: SessionMessage,
  base: NodeBase,
  stepIndex: number,
  toolCount: number,
): MessageNode | undefined => {
  switch (msg.type) {
    case "user":
    case "synthetic":
    case "system":
    case "skill":
      return promptNode(msg, base);
    case "assistant":
      return stepNode(msg, base, stepIndex, toolCount);
    case "compaction":
      return compactionNode(msg, base);
    case "idle":
      return { ...base, kind: "idle", outcome: msg.outcome, error: errorText(msg.error) };
    case "shell":
      return shellNode(msg, base);
    default:
      return undefined;
  }
};

const failed = (node: SessionDagNode): boolean => {
  switch (node.kind) {
    case "step":
      return node.error !== undefined;
    case "tool":
    case "subagent":
      return node.status === "error";
    case "compaction":
      return node.status === "failed";
    case "idle":
      return node.outcome === "failed";
    case "shell":
      return node.failed;
    default:
      return false;
  }
};

type LaneGraph = {
  readonly lane: SessionLane;
  readonly nodes: ReadonlyArray<SessionDagNode>;
  readonly edges: ReadonlyArray<SessionDagEdge>;
  readonly latest?: TokenCounts;
  readonly spawnSources: ReadonlyMap<string, ReadonlyArray<string>>;
};

type Frontier = { readonly ids: ReadonlyArray<string>; readonly kind: "flow" | "return" };

const advanceFrontier = (
  edges: SessionDagEdge[],
  previous: Frontier,
  messageId: string,
  calls: ReadonlyArray<SessionDagNode>,
): Frontier => {
  for (const source of previous.ids) edges.push({ source, target: messageId, kind: previous.kind });
  for (const { id } of calls) edges.push({ source: messageId, target: id, kind: "call" });
  return calls.length === 0
    ? { ids: [messageId], kind: "flow" }
    : { ids: calls.map((call) => call.id), kind: "return" };
};

const recordSpawnSources = (
  sources: Map<string, string[]>,
  calls: ReadonlyArray<SessionDagNode>,
) => {
  for (const call of calls) {
    if (call.kind !== "subagent" || !call.isLaunch || call.childSessionId === undefined) continue;
    const ids = sources.get(call.childSessionId) ?? [];
    ids.push(call.id);
    sources.set(call.childSessionId, ids);
  }
};

const buildLane = ({ info, messages, children }: SessionTree, parentId?: string): LaneGraph => {
  const childTitles = new Map(children.map(({ info }) => [info.id, titleOf(info)]));
  const spawnSources = new Map<string, string[]>();
  const nodes: SessionDagNode[] = [];
  const edges: SessionDagEdge[] = [];
  let frontier: Frontier = { ids: [], kind: "flow" };
  let latest: TokenCounts | undefined;
  let rank = 0;
  let steps = 0;
  let tools = 0;
  let totalCost = 0;
  let totalTokens = 0;

  for (const msg of messages) {
    const base = {
      id: `${info.id}:${msg.id}`,
      messageId: msg.id,
      laneId: info.id,
      rank,
      ...timings(msg.time),
    };
    const parts =
      msg.type === "assistant" ? msg.content.filter((part) => part.type === "tool") : [];
    const node = messageNode(msg, base, steps + 1, parts.length);
    if (node === undefined) continue;
    const calls = parts.map((part, index) =>
      toolNode(part, { ...base, id: `${base.id}:call:${index}`, rank: rank + 1 }, childTitles),
    );
    rank += calls.length === 0 ? 1 : 2;
    nodes.push(node);
    for (const call of calls) nodes.push(call);
    frontier = advanceFrontier(edges, frontier, node.id, calls);
    recordSpawnSources(spawnSources, calls);
    tools += calls.length;

    if (node.kind === "step") {
      steps++;
      latest = node.tokens ?? latest;
    }
    if (node.kind === "step" || node.kind === "compaction") {
      totalTokens += node.tokens?.total ?? 0;
      totalCost += node.cost ?? 0;
    }
  }

  const lane = {
    id: info.id,
    title: titleOf(info),
    parentId,
    firstNodeId: nodes[0]?.id,
    steps,
    tools,
    errorCount: nodes.filter(failed).length,
    totalTokens,
    totalCost,
  };
  return { lane, nodes, edges, latest, spawnSources };
};

export const buildSessionDag = (
  tree: SessionTree,
  now: () => number = Date.now,
): SessionDagPayload => {
  const lanes: SessionLane[] = [];
  const nodes: SessionDagNode[] = [];
  const edges: SessionDagEdge[] = [];
  const start = toMillis(tree.info.time.created);
  let end = start;
  const includeTime = (time: number | undefined) => {
    if (time !== undefined) end = Math.max(end ?? time, time);
  };

  const visit = (branch: SessionTree, parent?: LaneGraph): LaneGraph => {
    const graph = buildLane(branch, parent?.lane.id);
    lanes.push(graph.lane);
    for (const node of graph.nodes) {
      nodes.push(node);
      includeTime(node.completedAt ?? node.createdAt);
    }
    for (const edge of graph.edges) edges.push(edge);
    const { updated, busy, idle } = branch.info.time;
    includeTime(toMillis(updated));
    const started = toMillis(busy);
    if (started !== undefined && started > (toMillis(idle) ?? -Infinity))
      includeTime(toMillis(now()));

    if (parent !== undefined && graph.lane.firstNodeId !== undefined) {
      const sources = parent.spawnSources.get(graph.lane.id) ?? [];
      for (const source of sources)
        edges.push({ source, target: graph.lane.firstNodeId, kind: "spawn" });
    }
    for (const child of branch.children) visit(child, graph);
    return graph;
  };

  const root = visit(tree);
  const sum = (key: "steps" | "tools" | "errorCount" | "totalTokens" | "totalCost") =>
    lanes.reduce((total, lane) => total + lane[key], 0);
  return {
    sessionID: root.lane.id,
    title: root.lane.title,
    warnings: tree.warnings ?? [],
    lanes,
    nodes,
    edges,
    summary: {
      steps: root.lane.steps,
      totalSteps: sum("steps"),
      tools: sum("tools"),
      subagents: lanes.length - 1,
      errors: sum("errorCount"),
      latestNewTokens: root.latest?.newTokens ?? 0,
      latestCachedTokens: root.latest?.cachedTokens ?? 0,
      latestTotalTokens: root.latest?.total ?? 0,
      totalTokens: sum("totalTokens"),
      totalCost: sum("totalCost"),
      durationMs: elapsed(start ?? nodes[0]?.createdAt, end ?? toMillis(now())) ?? 0,
    },
  };
};
