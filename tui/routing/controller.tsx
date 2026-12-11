import type { Plugin } from "@opencode/plugin/tui";
import { TextAttributes } from "@opentui/core";
import type { JSX } from "@opentui/solid";
import { createSignal } from "solid-js";
import { FILE_NAME } from "../../tools/definitions/routing/index.ts";
import { h, show } from "../render.ts";
import { routingBlade } from "./blade.tsx";
import { sidebarFallbackLabel, sidebarSection } from "./controller-sidebar.tsx";
import { applied, isJevAvailable } from "./controls.tsx";
import { isProviderAvailable } from "./controls-models.tsx";
import { providerPicker } from "./controls-provider.tsx";
import {
  absent,
  assignDraft,
  catalogue,
  configuredProfiles,
  copy,
  type Draft,
  empty,
  effortDots,
  type FallbackReason,
  messageOf,
  type Model,
  normalizeCost,
  type Resolution,
  resolve,
  resolveEffectiveDraft,
  type SelectionMethod,
  save,
  usableDraft,
} from "./data.ts";
import {
  activeCatalogModel,
  activeModelRef,
  decisionsFor,
  directoryFor,
  effectiveDraft,
  ensure,
  isLoading,
  modelListFor,
  resetDecisions,
  routeSession,
  type RoutingState,
  snapshotFor,
} from "./controller-snapshot.ts";
import { type JudgeView, judgeView } from "./history.ts";
import { page, type TabId } from "./page.tsx";

const PAGE = "Routing";

/** The `session.panel` name the history blade answers to. The sidebar fold opens it by click. */
const HISTORY_PANEL = "spectre.routing.history";

const VIEW = "view";


const sessionModelRef = (
  model:
    | { readonly providerID: string; readonly id: string; readonly variant?: string }
    | undefined,
): string | undefined => {
  if (model === undefined) return undefined;
  return model.variant === undefined
    ? `${model.providerID}/${model.id}`
    : `${model.providerID}/${model.id}#${model.variant}`;
};

const subagentProfileIndex = (
  profiles: ReadonlyArray<{ readonly name: string; readonly agent: string }>,
  resolutions: ReadonlyArray<Resolution>,
  sessionRef: string | undefined,
  agent: string | undefined,
): number | undefined => {
  if (sessionRef !== undefined) {
    const exact = resolutions.findIndex(
      (one, at) => one.ref === sessionRef && profiles[at]?.agent === agent,
    );
    if (exact !== -1) return exact;
    const byRef = resolutions.findIndex((one) => one.ref === sessionRef);
    if (byRef !== -1) return byRef;
  }
  const byAgent = profiles.findIndex((one) => one.agent === agent);
  return byAgent === -1 ? undefined : byAgent;
};

export const subagentLine = (input: {
  readonly session:
    | {
        readonly parentID?: string | null;
        readonly agent?: string;
        readonly model?: {
          readonly providerID: string;
          readonly id: string;
          readonly variant?: string;
        };
      }
    | undefined;
  readonly profiles: ReadonlyArray<{ readonly name: string; readonly agent: string }>;
  readonly resolutions: ReadonlyArray<Resolution>;
}): string | undefined => {
  if (!input.session?.parentID) return undefined;
  const sessionRef = sessionModelRef(input.session.model);
  const index = subagentProfileIndex(
    input.profiles,
    input.resolutions,
    sessionRef,
    input.session.agent,
  );
  const row = index === undefined ? undefined : input.resolutions[index];
  // A profile that did not resolve has no model to show. Reporting the model
  // the child inherited would name the parent's choice as this profile's.
  if (row?.problem !== undefined) return "Error";
  const ref = sessionRef ?? row?.ref;
  if (ref === undefined) return undefined;

  const name =
    (index === undefined ? undefined : input.profiles[index]?.name) ??
    input.session.agent ??
    "subagent";
  const matched = row?.ref === ref;
  const aliasText = matched ? (row?.alias ?? ref) : ref;
  const dots = matched ? effortDots(row?.rung) : effortDots(input.session.model?.variant);
  const normalizedCost = normalizeCost(row?.cost);
  const cost = normalizedCost !== undefined && matched ? `, ${normalizedCost}` : "";
  return `${name} ${aliasText} ${dots}${cost}`;
};

export const subagentFooter = (input: {
  readonly theme: Plugin.Context["theme"];
  readonly line: () => string | undefined;
}): JSX.Element =>
  show(
    () => input.line() !== undefined,
    () =>
      h(
        "box",
        { flexDirection: "row", gap: 1, paddingLeft: 3, paddingRight: 3 },
        h("text", { fg: input.theme.text.faint }, "Routing"),
        h("text", { fg: input.theme.text.base }, () => input.line() ?? ""),
      ),
  );

/**
 * Owns every routing surface in the TUI: the sidebar section, the subagent
 * footer, the modal page, the route that reopens it, and the session panel
 * with the session's routing history.
 */
export const registerRouting = (
  context: Plugin.Context,
): {
  /** Opens the routing modal over the current session. */
  readonly open: () => void;
  /** Disposes the registrations this controller made. */
  readonly stop: () => void;
} => {
  const defaultDirectory = context.data.location.default().directory;
  const initial = context.location?.directory ?? defaultDirectory;

  const [view, setView] = context.storage.store(VIEW, {
    initial: { open: true },
  });
  const open = () => view.open ?? true;

  let modalOpen = false;

  const [revision, setRevision] = createSignal(0);

  const store: RoutingState = {
    context,
    defaultDirectory,
    cache: new Map(),
    current: undefined,
    draft: copy(empty(initial)),
    loading: undefined,
    inflight: undefined,
    decisions: new Map(),
    editingProvider: undefined,
    snapshots: new Map(),
    revision,
    bumpRevision: () => setRevision((value) => value + 1),
    refreshModal: () => {
      if (modalOpen) showModal();
    },
  };

  let activeTab: TabId = "configured";
  const cursor = { configured: 0, profiles: 0, allowlist: 0, crosscheck: 0 };


  const persist = async (): Promise<void> => {
    const sessionID = routeSession(store);
    const models = catalogue(modelListFor(store, sessionID) ?? []);
    const activeModel = activeCatalogModel(store, models, sessionID);
    const sanitized =
      store.editingProvider !== undefined && store.editingProvider !== activeModel?.providerID
        ? usableDraft(store.draft, models)
        : resolveEffectiveDraft(store.draft, models, activeModel).clean;
    store.editingProvider = undefined;
    try {
      const writtenPath = await save(sanitized);
      const committed = copy({ ...sanitized, source: writtenPath, problems: [] });
      assignDraft(store.draft, committed);
      store.cache.clear();
      store.cache.set(committed.directory, copy(committed));
      store.bumpRevision();
      context.ui.toast.show({
        title: "Routing",
        message: "The config was written",
        variant: "success",
      });
    } catch (problem) {
      assignDraft(store.draft, copy(sanitized));
      store.bumpRevision();
      context.ui.toast.show({
        title: "Routing",
        message: messageOf(problem),
        variant: "error",
      });
    }
  };

  const onSave = (): void => {
    void persist();
  };

  const onChange = (next: Draft): void => {
    assignDraft(store.draft, copy(next));
    store.bumpRevision();
  };

  const cursorInput = () => ({
    selectedRow: cursor.configured,
    selectedProfileListRow: cursor.profiles,
    selectedEntryRow: cursor.allowlist,
    selectedCrosscheckRow: cursor.crosscheck,
    onRowChange: (next: number) => {
      cursor.configured = next;
    },
    onProfileListRowChange: (next: number) => {
      cursor.profiles = next;
    },
    onEntryRowChange: (next: number) => {
      cursor.allowlist = next;
    },
    onCrosscheckRowChange: (next: number) => {
      cursor.crosscheck = next;
    },
  });

  const renderModal = () => {
    const sessionID = routeSession(store);
    const target = directoryFor(store, sessionID);
    const { models, clean, fallback } = effectiveDraft(store, sessionID, true);
    const active = configuredProfiles(clean);
    const found = resolve(clean, models);

    const rows = active.map((profile, atIndex) => ({
      profile,
      resolution: found[atIndex] ?? absent(profile.name),
    }));

    const allow = clean.models.map((one) => {
      const model = models.find((two) => {
        const head = `${two.providerID}/${two.id}`;
        return one.ref === head || one.ref.startsWith(`${head}#`);
      });
      return { alias: one.alias, ref: one.ref, priority: one.priority, model };
    });

    return page({
      rows,
      models: allow,
      catalogue: models,
      draft: clean,
      fallback,
      sessionModel: activeModelRef(store, sessionID),
      jevAvailable: isJevAvailable(clean, decisionsFor(store, target)),
      tab: activeTab,
      ...cursorInput(),
      loading: isLoading(store, target),
      onTabChange: (next) => {
        activeTab = next;
        showModal();
      },
      onChange: (next) => {
        onChange(next);
        showModal();
      },
      onProviderChange: (next) => {
        store.editingProvider = next.provider;
        onChange(next);
        showModal();
      },
      onSave: () => {
        onSave();
        context.ui.dialog.clear();
      },
      onClose: () => {
        if (store.editingProvider !== undefined) {
          store.editingProvider = undefined;
          store.cache.delete(target);
          if (store.current === target) store.current = undefined;
          store.bumpRevision();
        }
        context.ui.dialog.clear();
      },
      source: clean.source,
    });
  };

  let modalGeneration = 0;

  const showModal = (): void => {
    modalOpen = true;
    // Replacing a shown dialog calls the previous close callback. The
    // generation keeps the new dialog from being marked closed by it.
    const generation = ++modalGeneration;
    context.ui.dialog.show(
      () => renderModal(),
      () => {
        if (generation === modalGeneration) modalOpen = false;
      },
    );
    context.ui.dialog.set({ size: "xlarge", centered: true });
  };

  const openModal = async (): Promise<void> => {
    store.editingProvider = undefined;
    const sessionID = routeSession(store);
    await ensure(store, directoryFor(store, sessionID));
    resetDecisions(store);
    const { models, clean } = effectiveDraft(store, sessionID);
    if (!isProviderAvailable(clean.provider, models)) {
      void providerPicker({
        dialog: context.ui.dialog,
        draft: clean,
        models,
      }).then((edit) => {
        if (edit !== undefined) {
          const next = applied(clean, edit);
          store.editingProvider = next.provider;
          onChange(next);
        }
        showModal();
      });
      return;
    }
    showModal();
  };

  const stopRouter = context.ui.router.register({
    name: PAGE,
    render: renderModal,
  });

  const stopSidebar = context.ui.slot({
    append: "sidebar.content",
    render: (input) =>
      sidebarSection({
        theme: context.theme,
        open,
        onToggle: () => {
          const next = !open();
          void setView((held) => {
            held.open = next;
          }).catch(() => undefined);
        },
        onOpenModal: () => openModal(),
        onOpenHistory: () => context.ui.panel.open(HISTORY_PANEL),
        rows: () => snapshotFor(store, input.sessionID).rows,
        usingDefaults: () => snapshotFor(store, input.sessionID).fallback !== undefined,
        warningText: () => sidebarFallbackLabel(snapshotFor(store, input.sessionID).fallback),
        method: () => snapshotFor(store, input.sessionID).method,
      }),
  });

  const stopComposer = context.ui.slot({
    append: "session.composer.top",
    render: (input) =>
      subagentFooter({
        theme: context.theme,
        line: () => {
          const session = context.data.session.get(input.sessionID);
          if (session?.parentID == null) return undefined;
          const snapshot = snapshotFor(store, input.sessionID);
          return subagentLine({
            session,
            profiles: configuredProfiles(snapshot.clean),
            resolutions: snapshot.rows,
          });
        },
      }),
  });

  const stopHistory = context.ui.slot({
    append: "session.panel",
    render: (panel) =>
      show(
        () => panel.name === HISTORY_PANEL,
        () =>
          routingBlade({
            context,
            panel,
            judgeView: () => snapshotFor(store, panel.sessionID).judge,
          }),
      ),
  });

  // The panel opens by clicking the history fold in the sidebar, not by a
  // command: the blocks are the way in, so no palette entry claims it.

  return {
    open: () => {
      void openModal();
    },
    stop: () => {
      stopComposer();
      stopSidebar();
      stopRouter();
      stopHistory();
    },
  };
};
