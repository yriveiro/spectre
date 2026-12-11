import type { Plugin } from "@opencode/plugin/tui";
import { createSignal } from "solid-js";
import { routingBlade } from "./blade.tsx";
import { sidebarFallbackLabel, sidebarSection } from "./controller-sidebar.tsx";
import { type RoutingState, snapshotFor } from "./controller-snapshot.ts";
import { subagentFooter, subagentLine } from "./controller-composer.tsx";
import { createRoutingModal } from "./controller-modal.tsx";
import { configuredProfiles, copy, empty } from "./data.ts";
import { show } from "../render.ts";

const PAGE = "Routing";

/** The `session.panel` name the history blade answers to. The sidebar fold opens it by click. */
const HISTORY_PANEL = "spectre.routing.history";

const VIEW = "view";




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
    refreshModal: () => modal.refreshIfOpen(),
  };

  const modal = createRoutingModal({ context, store });


  const stopRouter = context.ui.router.register({
    name: PAGE,
    render: () => modal.render(),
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
        onOpenModal: () => modal.open(),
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
      void modal.open();
    },
    stop: () => {
      stopComposer();
      stopSidebar();
      stopRouter();
      stopHistory();
    },
  };
};
