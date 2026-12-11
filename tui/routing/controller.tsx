import type { Plugin } from "@opencode/plugin/tui";
import { TextAttributes } from "@opentui/core";
import type { JSX } from "@opentui/solid";
import { createSignal } from "solid-js";
import { FILE_NAME } from "../../tools/definitions/routing/index.ts";
import { h, show } from "../render.ts";
import { routingBlade } from "./blade.tsx";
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

const collapsedSummary = (
  theme: Plugin.Context["theme"],
  rows: ReadonlyArray<Resolution>,
  usingDefaults: boolean,
  method: SelectionMethod["badge"],
): JSX.Element => {
  const active = rows.filter((one) => one.problem === undefined && one.ref !== undefined).length;
  const bad = rows.filter((one) => one.problem !== undefined).length;
  if (usingDefaults && bad === 0) {
    return h(
      "text",
      { fg: theme.text.muted, wrapMode: "none", truncate: true, flexShrink: 1, minWidth: 0 },
      " (",
      h("span", { style: { fg: theme.text.feedback.warning.base } }, "⚠"),
      ` defaults · ${method})`,
    );
  }
  const errors = bad > 0 ? `, ${bad} error${bad > 1 ? "s" : ""}` : "";
  return h(
    "text",
    { fg: theme.text.muted, wrapMode: "none", truncate: true, flexShrink: 1, minWidth: 0 },
    ` (${active} active${errors} · ${method})`,
  );
};

const sidebarRow = (
  theme: Plugin.Context["theme"],
  row: Resolution,
  usingDefaults: boolean,
  onOpen: () => void,
): JSX.Element => {
  const failed = row.problem !== undefined;
  const errorColor = theme.text.feedback.error?.base ?? theme.text.feedback.warning.base;
  const dotColor = failed
    ? errorColor
    : usingDefaults
      ? theme.text.feedback.warning.base
      : (theme.text.feedback.success?.base ?? theme.text.base);
  const statusColor = failed ? errorColor : theme.text.muted;
  const aliasText = failed ? "Error" : (row.alias ?? row.ref ?? "-");
  const dots = failed ? "" : effortDots(row.rung);

  return h(
    "box",
    {
      flexDirection: "row",
      gap: 1,
      minWidth: 0,
      onMouseUp: onOpen,
    },
    h("text", { flexShrink: 0, fg: dotColor }, "•"),
    h(
      "text",
      {
        fg: theme.text.base,
        attributes: TextAttributes.BOLD,
        wrapMode: "none",
        truncate: true,
        flexGrow: 1,
        flexShrink: 1,
        minWidth: 0,
      },
      row.profile,
    ),
    h(
      "text",
      {
        fg: statusColor,
        wrapMode: "none",
        flexShrink: 0,
      },
      aliasText,
    ),
    h(
      "text",
      {
        fg: statusColor,
        wrapMode: "none",
        flexShrink: 0,
      },
      dots,
    ),
  );
};

const sidebarHeader = (input: {
  readonly theme: Plugin.Context["theme"];
  readonly open: () => boolean;
  readonly onToggle: () => void;
  readonly onOpenModal: () => void;
  readonly rows: () => ReadonlyArray<Resolution>;
  readonly usingDefaults: () => boolean;
  readonly method: () => SelectionMethod["badge"];
}): JSX.Element =>
  h(
    "box",
    { flexDirection: "row", gap: 1, width: "100%", minWidth: 0 },
    // The wedge is its own box, so a click on it toggles the collapse and
    // stops there, and a click anywhere else on the header opens the modal.
    // Two handlers in disjoint subtrees cannot fire for one click.
    h(
      "box",
      { flexShrink: 0, onMouseDown: input.onToggle },
      h("text", { fg: input.theme.text.base, flexShrink: 0 }, () => (input.open() ? "▼" : "▶")),
    ),
    h(
      "box",
      {
        flexDirection: "row",
        justifyContent: "space-between",
        gap: 1,
        minWidth: 0,
        flexShrink: 1,
        onMouseDown: input.onOpenModal,
      },
      h(
        "box",
        { flexDirection: "row", minWidth: 0, flexShrink: 1 },
        h(
          "text",
          {
            fg: input.theme.text.base,
            attributes: TextAttributes.BOLD,
            wrapMode: "none",
            flexShrink: 0,
          },
          "Routing",
        ),
        () =>
          input.open()
            ? null
            : collapsedSummary(input.theme, input.rows(), input.usingDefaults(), input.method()),
      ),
      show(
        () => input.open(),
        () =>
          h("text", { fg: input.theme.text.muted, wrapMode: "none", flexShrink: 0 }, input.method),
      ),
    ),
  );

export const sidebarFallbackLabel = (reason: FallbackReason | undefined): string => {
  if (reason === "empty-models") return "No models — using defaults";
  if (reason === "unavailable-models") return "Models unavailable — defaults";
  return `No ${FILE_NAME} — using defaults`;
};

const sidebarDefaultsWarning = (
  theme: Plugin.Context["theme"],
  label: string,
  onOpen: () => void,
): ReadonlyArray<JSX.Element> => [
  h("box", { height: 1 }),
  h(
    "box",
    { flexDirection: "row", gap: 1, minWidth: 0, onMouseUp: onOpen },
    h("text", { flexShrink: 0, fg: theme.text.feedback.warning.base }, "⚠"),
    h(
      "text",
      {
        fg: theme.text.muted,
        wrapMode: "none",
        truncate: true,
        flexGrow: 1,
        flexShrink: 1,
        minWidth: 0,
      },
      label,
    ),
  ),
];

export const sidebarSection = (input: {
  readonly theme: Plugin.Context["theme"];
  readonly open: () => boolean;
  readonly onToggle: () => void;
  readonly onOpenModal: () => void;
  readonly onOpenHistory: () => void;
  readonly rows: () => ReadonlyArray<Resolution>;
  readonly usingDefaults?: () => boolean;
  readonly warningText?: () => string;
  readonly method?: () => SelectionMethod["badge"];
}): JSX.Element => {
  const usingDefaults = () => input.usingDefaults?.() ?? false;
  const warningText = () => input.warningText?.() ?? `No ${FILE_NAME} — using defaults`;
  const method = () => input.method?.() ?? "Session";
  return show(
    () => input.rows().length > 0,
    () =>
      h(
        "box",
        { flexDirection: "column", width: "100%" },
        sidebarHeader({
          theme: input.theme,
          open: input.open,
          onToggle: input.onToggle,
          onOpenModal: input.onOpenModal,
          rows: input.rows,
          usingDefaults,
          method,
        }),
        h(
          "box",
          { flexDirection: "column", width: "100%" },
          show(
            () => input.open(),
            () =>
              h("box", { flexDirection: "column", width: "100%" }, () => {
                const defaults = usingDefaults();
                const items = input
                  .rows()
                  .map((row) => sidebarRow(input.theme, row, defaults, input.onOpenModal));
                return defaults
                  ? [
                      ...items,
                      ...sidebarDefaultsWarning(input.theme, warningText(), input.onOpenModal),
                    ]
                  : items;
              }),
          ),
        ),
        h("box", { height: 1 }),
        // The statistics row is a sibling of the rows box, not inside it, so a
        // click cannot race a collapse into a panel open, and it renders in
        // both the expanded and collapsed states so the panel stays reachable.
        h(
          "box",
          { flexDirection: "row", gap: 1, width: "100%", onMouseUp: input.onOpenHistory },
          h("text", { fg: input.theme.text.muted, flexShrink: 0 }, "⏱"),
          h("text", { fg: input.theme.text.muted, wrapMode: "none" }, "see routing statistics"),
        ),
      ),
  );
};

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
