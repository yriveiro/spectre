import type { Plugin, Tool } from "@opencode/plugin/effect";
import type { Session } from "@opencode/schema/session";
import { scopedState } from "#tools/scoped";
import type { Memory } from "./policy";

/**
 * Per-session decision memory and the reroute record, owned by the plugin instance.
 *
 * `memories` holds one `Memory` per session, `remember` is its only writer, and
 * `rerouted` holds the call ids the guard renamed so the tool can prefix the
 * sentinel on the answer. `endOfWorkSynced` records the sessions whose durable
 * end-of-work entry is present. All three are capped, because a session id is
 * never reused and an uncapped map grows with it.
 */

const MAX_SESSIONS = 64;
const MAX_REROUTED = 256;

interface SearchState {
  readonly memories: Map<Session.ID, Memory>;
  readonly rerouted: Map<Tool.CallID, "grep" | "shell">;
  readonly endOfWorkSynced: Set<Session.ID>;
}

export const searchState = (ctx: Plugin.Context): SearchState =>
  scopedState(ctx, "search.state", () => ({
    memories: new Map(),
    rerouted: new Map(),
    endOfWorkSynced: new Set(),
  }));

export const memoriesOf = (ctx: Plugin.Context): Map<Session.ID, Memory> =>
  searchState(ctx).memories;

export const reroutedOf = (ctx: Plugin.Context): Map<Tool.CallID, "grep" | "shell"> =>
  searchState(ctx).rerouted;

export const endOfWorkSyncedOf = (ctx: Plugin.Context): Set<Session.ID> =>
  searchState(ctx).endOfWorkSynced;

const evictOldest = <Key, Value>(map: Map<Key, Value>, cap: number): void => {
  if (map.size < cap) return;
  const oldest = map.keys().next();
  if (!oldest.done) map.delete(oldest.value);
};

const fresh = (): Memory => ({
  // A session that has run no request snapshot has not been shown to lack the
  // tool, and a reroute that cannot resolve fails at the host in the same step.
  search: true,
  touched: 0,
  asked: new Map(),
  reads: 0,
  edited: new Set(),
  editedCode: new Set(),
  mutation: 0,
  measured: {},
  spent: new Set(),
  subagents: 0,
  shunted: new Map(),
  shellReadRefused: new Set(),
});

/** The session's `Memory`, created on first use, evicting the oldest at the cap. */
export const memoryOf = (ctx: Plugin.Context, sessionID: Session.ID): Memory => {
  const memories = memoriesOf(ctx);
  const hit = memories.get(sessionID);
  if (hit !== undefined) return hit;
  evictOldest(memories, MAX_SESSIONS);
  const created = fresh();
  memories.set(sessionID, created);
  return created;
};

export const remember = (ctx: Plugin.Context, sessionID: Session.ID, next: Memory): void => {
  const memories = memoriesOf(ctx);
  if (!memories.has(sessionID)) memoryOf(ctx, sessionID);
  memories.set(sessionID, next);
};

export const markRerouted = (
  ctx: Plugin.Context,
  id: Tool.CallID,
  origin: "grep" | "shell",
): void => {
  const rerouted = reroutedOf(ctx);
  if (rerouted.has(id)) return;
  evictOldest(rerouted, MAX_REROUTED);
  rerouted.set(id, origin);
};
