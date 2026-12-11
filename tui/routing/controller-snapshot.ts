import type { Plugin } from "@opencode/plugin/tui";
import { isJevAvailable } from "./controls.tsx";
import {
  absent,
  catalogue,
  configuredProfiles,
  copy,
  type Draft,
  directoryOf,
  empty,
  type FallbackReason,
  type Model,
  type MutableDraft,
  messageOf,
  type Resolution,
  read,
  resolve,
  resolveEffectiveDraft,
  type SelectionMethod,
  selectionMethodOf,
  usableDraft,
} from "./data.ts";
import { type JudgeView, judgeView } from "./history.ts";

/** One memoised draft per revision and directory, read through shared state. */
export type RoutingState = {
  readonly context: Plugin.Context;
  readonly defaultDirectory: string;
  readonly cache: Map<string, Draft>;
  current: string | undefined;
  draft: MutableDraft;
  loading: string | undefined;
  inflight: Promise<void> | undefined;
  readonly decisions: Map<string, ReadonlySet<string>>;
  editingProvider: string | undefined;
  readonly snapshots: Map<
    string,
    {
      readonly rev: number;
      readonly modelsKey: string;
      readonly activeRef: string | undefined;
      readonly snapshot: Snapshot;
    }
  >;
  readonly revision: () => number;
  readonly bumpRevision: () => void;
  readonly refreshModal: () => void;
};

/** Make one directory's draft the active one, keeping the edits of the last. */
export const adopt = (state: RoutingState, next: Draft, notify = true): void => {
  if (state.current !== undefined && state.current === state.draft.directory)
    state.cache.set(state.current, copy(state.draft));
  state.draft = copy(next);
  state.current = next.directory;
  if (notify) state.bumpRevision();
};

/** The session the modal was opened over, when the route is one. */
export const routeSession = (state: RoutingState): string | undefined => {
  const route = state.context.ui.router.current();
  return route.type === "session" ? route.sessionID : undefined;
};

/** The session's directory, or the TUI's own default location when no session is open. */
export const directoryFor = (state: RoutingState, sessionID?: string): string =>
  directoryOf({
    sessionID,
    session: (id) => state.context.data.session.get(id),
    route: state.context.ui.router.current(),
    location: state.context.location,
    fallback: state.defaultDirectory,
  });

/** Read one directory into the cache, once. A second caller joins the read. */
export const ensure = async (state: RoutingState, target: string): Promise<void> => {
  if (state.current === target) return;
  const cached = state.cache.get(target);
  if (cached !== undefined) {
    adopt(state, cached);
    return;
  }
  if (state.loading === target && state.inflight !== undefined) return state.inflight;
  state.loading = target;
  state.inflight = read(target)
    .then((found) => {
      state.cache.set(target, found);
      if (state.loading !== target) return;
      state.loading = undefined;
      adopt(state, found);
      state.refreshModal();
    })
    .catch((problem: unknown) => {
      const blank = empty(target);
      state.cache.set(target, blank);
      if (state.loading !== target) return;
      state.loading = undefined;
      adopt(state, blank);
      state.context.ui.toast.show({
        title: "Routing",
        message: `The config could not be read: ${messageOf(problem)}`,
        variant: "error",
      });
    });
  return state.inflight;
};

/** The draft for this session's directory, or an empty draft while it loads. */
export const hold = (state: RoutingState, sessionID?: string): Draft => {
  const target = directoryFor(state, sessionID);
  if (state.current === target) return state.draft;
  const cached = state.cache.get(target);
  if (cached !== undefined) {
    adopt(state, cached, false);
    return state.draft;
  }
  void ensure(state, target);
  return empty(target);
};

// The decision models the host lists as available, by directory.
export const decisionsFor = (state: RoutingState, directory: string): ReadonlySet<string> => {
  const listed = state.decisions.get(directory);
  if (listed !== undefined) return listed;
  const none: ReadonlySet<string> = new Set();
  state.decisions.set(directory, none);
  void state.context.client.model
    .list({ location: { directory }, types: ["decision"] })
    .then((found) => {
      state.decisions.set(
        directory,
        new Set(found.data.map((one) => `${one.providerID}/${one.id}`)),
      );
      state.bumpRevision();
      state.refreshModal();
    })
    .catch(() => state.decisions.delete(directory));
  return none;
};

export const resetDecisions = (state: RoutingState): void => {
  state.decisions.clear();
};

export const modelListFor = (
  state: RoutingState,
  sessionID?: string,
): ReadonlyArray<unknown> | undefined => {
  const location =
    (sessionID === undefined ? undefined : state.context.data.session.get(sessionID)?.location) ??
    state.context.location;
  const atSession = state.context.data.location.model.list(location);
  if (atSession !== undefined) return atSession;
  void state.context.data.location.model.sync?.(location)?.catch(() => undefined);
  if (location !== state.context.location) {
    const atDefault = state.context.data.location.model.list(state.context.location);
    if (atDefault !== undefined) return atDefault;
  }
  return undefined;
};

const mainSessionID = (state: RoutingState, sessionID?: string): string | undefined => {
  const target = sessionID ?? routeSession(state);
  if (target === undefined) return undefined;
  if (typeof state.context.data.session.root === "function") {
    const root = state.context.data.session.root(target);
    if (state.context.data.session.get(root) !== undefined) return root;
  }
  let cursor = target;
  const seen = new Set<string>();
  while (!seen.has(cursor)) {
    seen.add(cursor);
    const parentID: string | undefined = state.context.data.session.get(cursor)?.parentID;
    if (parentID === undefined) return cursor;
    if (state.context.data.session.get(parentID) === undefined) return cursor;
    cursor = parentID;
  }
  return target;
};

export const activeModelRef = (state: RoutingState, sessionID?: string): string | undefined => {
  const target = sessionID ?? routeSession(state);
  const rootID = mainSessionID(state, sessionID);
  const fromMain = rootID === undefined ? undefined : state.context.data.session.get(rootID)?.model;
  if (fromMain !== undefined) return `${fromMain.providerID}/${fromMain.id}`;
  const fromTarget =
    target === undefined ? undefined : state.context.data.session.get(target)?.model;
  if (fromTarget !== undefined) return `${fromTarget.providerID}/${fromTarget.id}`;
  const fromPrompt = state.context.ui.model?.current?.();
  if (fromPrompt !== undefined) return `${fromPrompt.providerID}/${fromPrompt.modelID}`;
  return undefined;
};

export const activeCatalogModel = (
  state: RoutingState,
  models: ReadonlyArray<Model>,
  sessionID?: string,
): Model | undefined => {
  const ref = activeModelRef(state, sessionID);
  if (ref === undefined) return undefined;
  return models.find((one) => `${one.providerID}/${one.id}` === ref);
};

export const effectiveDraft = (
  state: RoutingState,
  sessionID?: string,
  respectProviderEdit = false,
): {
  readonly models: ReadonlyArray<Model>;
  readonly clean: Draft;
  readonly fallback: FallbackReason | undefined;
} => {
  const models = catalogue(modelListFor(state, sessionID) ?? []);
  const held = hold(state, sessionID);
  const activeModel = activeCatalogModel(state, models, sessionID);
  if (
    respectProviderEdit &&
    state.editingProvider !== undefined &&
    state.editingProvider !== activeModel?.providerID
  ) {
    return { models, clean: usableDraft(held, models), fallback: undefined };
  }
  const resolved = resolveEffectiveDraft(held, models, activeModel);
  return { models, clean: resolved.clean, fallback: resolved.fallback };
};

export type Snapshot = {
  readonly models: ReadonlyArray<Model>;
  readonly clean: Draft;
  readonly fallback: FallbackReason | undefined;
  readonly rows: ReadonlyArray<Resolution>;
  readonly method: SelectionMethod["badge"];
  readonly judge: JudgeView;
};

// One snapshot per revision and directory: every surface reads the same
// draft through this function instead of resolving its own.
export const snapshotFor = (state: RoutingState, sessionID: string): Snapshot => {
  const rev = state.revision();
  const target = directoryFor(state, sessionID);
  const listed = modelListFor(state, sessionID);
  const modelsKey =
    listed === undefined
      ? "pending"
      : listed
          .map((one) => {
            const model = one as { readonly providerID?: unknown; readonly id?: unknown };
            return `${String(model.providerID ?? "")}/${String(model.id ?? "")}`;
          })
          .join("");
  const activeRef = activeModelRef(state, sessionID);
  const key = `${target} ${sessionID}`;
  const cached = state.snapshots.get(key);
  if (
    cached !== undefined &&
    cached.rev === rev &&
    cached.modelsKey === modelsKey &&
    cached.activeRef === activeRef
  )
    return cached.snapshot;
  const emptySnapshot: Snapshot = {
    models: [],
    clean: empty(target),
    fallback: undefined,
    rows: [],
    method: "Session",
    judge: judgeView([], undefined),
  };
  const ready = state.current === target || state.cache.has(target);
  if (!ready || listed === undefined) {
    state.snapshots.set(key, { rev, modelsKey, activeRef, snapshot: emptySnapshot });
    if (!ready) void ensure(state, target);
    return emptySnapshot;
  }
  const { models, clean, fallback } = effectiveDraft(state, sessionID);
  const active = configuredProfiles(clean);
  const found = active.length === 0 ? [] : resolve(clean, models);
  const rows = active.map((profile, atIndex) => found[atIndex] ?? absent(profile.name));
  const snapshot: Snapshot = {
    models,
    clean,
    fallback,
    rows,
    method: selectionMethodOf({
      draft: clean,
      jevAvailable: isJevAvailable(clean, decisionsFor(state, target)),
      sessionModel: activeModelRef(state, sessionID),
    }).badge,
    judge: judgeView(active, clean.judge),
  };
  state.snapshots.set(key, { rev, modelsKey, activeRef, snapshot });
  return snapshot;
};

export const isDirectoryReady = (state: RoutingState, target: string): boolean =>
  state.current === target || state.cache.has(target);

export const isLoading = (state: RoutingState, target: string): boolean => state.loading === target;
