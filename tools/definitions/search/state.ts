import type { Plugin, Tool } from "@opencode/plugin/effect";
import type { Session } from "@opencode/schema/session";
import { memoIn, scopedState } from "#tools/scoped";
import type { Memory } from "./policy";

const MAX_SESSIONS = 64;
const MAX_REROUTED = 256;

interface SearchState {
  readonly memories: Map<Session.ID, Memory>;
  readonly rerouted: Map<Tool.CallID, "grep" | "shell">;
  readonly endOfWorkSynced: Set<Session.ID>;
}

const searchState = (ctx: Plugin.Context): SearchState =>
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

const unseenMemory = (): Memory => ({
  search: true,
  touched: 0,
  asked: new Map(),
  reads: 0,
  edited: new Set(),
  editedCode: new Set(),
  mutation: 0,
  measured: { coversSession: false },
  spent: new Set(),
  subagents: 0,
  spawns: 0,
  packed: 0,
  shunted: new Map(),
  shellReadRefused: new Set(),
  receipts: 0,
});

/** The session's `Memory`, created on first use, evicting the oldest at the cap. */
export const memoryOf = (ctx: Plugin.Context, sessionID: Session.ID): Memory => {
  const memories = memoriesOf(ctx);
  if (!memories.has(sessionID)) evictOldest(memories, MAX_SESSIONS);
  return memoIn(memories, sessionID, unseenMemory);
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
