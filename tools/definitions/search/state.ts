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
  readonly orientDue: Set<Session.ID>;
  readonly cues: Map<Session.ID, boolean>;
}

const searchState = (ctx: Plugin.Context): SearchState =>
  scopedState(ctx, "search.state", () => ({
    memories: new Map(),
    rerouted: new Map(),
    endOfWorkSynced: new Set(),
    orientDue: new Set(),
    cues: new Map(),
  }));

export const memoriesOf = (ctx: Plugin.Context): Map<Session.ID, Memory> =>
  searchState(ctx).memories;

export const reroutedOf = (ctx: Plugin.Context): Map<Tool.CallID, "grep" | "shell"> =>
  searchState(ctx).rerouted;

export const endOfWorkSyncedOf = (ctx: Plugin.Context): Set<Session.ID> =>
  searchState(ctx).endOfWorkSynced;

export const orientDueOf = (ctx: Plugin.Context): Set<Session.ID> => searchState(ctx).orientDue;

export const markOrientDue = (ctx: Plugin.Context, sessionID: Session.ID): void => {
  const orientDue = orientDueOf(ctx);
  if (orientDue.has(sessionID)) return;
  evictOldest(orientDue, MAX_SESSIONS);
  orientDue.add(sessionID);
};

export const takeOrientDue = (ctx: Plugin.Context, sessionID: Session.ID): boolean =>
  orientDueOf(ctx).delete(sessionID);

export const markCue = (
  ctx: Plugin.Context,
  sessionID: Session.ID,
  cue: boolean | undefined,
): void => {
  if (cue === undefined) return;
  const cues = searchState(ctx).cues;
  if (!cues.has(sessionID)) evictOldest(cues, MAX_SESSIONS);
  cues.set(sessionID, cue);
};

export const cueFor = (ctx: Plugin.Context, sessionID: Session.ID): boolean | undefined =>
  searchState(ctx).cues.get(sessionID);

const evictOldest = <Key>(
  collection: { readonly size: number; keys(): IterableIterator<Key>; delete(value: Key): boolean },
  cap: number,
): void => {
  if (collection.size < cap) return;
  const oldest = collection.keys().next();
  if (!oldest.done) collection.delete(oldest.value);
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
