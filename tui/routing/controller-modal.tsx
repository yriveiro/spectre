import type { Plugin } from "@opencode/plugin/tui";
import {
  activeCatalogModel,
  activeModelRef,
  decisionsFor,
  directoryFor,
  effectiveDraft,
  ensure,
  isLoading,
  modelListFor,
  type RoutingState,
  resetDecisions,
  routeSession,
} from "./controller-snapshot.ts";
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
  messageOf,
  resolve,
  resolveEffectiveDraft,
  save,
  usableDraft,
} from "./data.ts";
import { page } from "./page.tsx";
import type { TabId } from "./page-types.ts";

/**
 * The routing modal controller: the page render, the dialog open/show
 * cycle, and the config write path. Owns the modal chrome state so the hub
 * only wires slots and opens the modal.
 */
export const createRoutingModal = (input: {
  readonly context: Plugin.Context;
  readonly store: RoutingState;
}): {
  readonly render: () => ReturnType<typeof page>;
  readonly show: () => void;
  readonly open: () => Promise<void>;
  readonly refreshIfOpen: () => void;
} => {
  const { context, store } = input;

  let activeTab: TabId = "configured";
  const cursor = { configured: 0, profiles: 0, allowlist: 0, crosscheck: 0 };
  let modalOpen = false;
  let modalGeneration = 0;

  const saveCurrent = async (): Promise<void> => {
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
    void saveCurrent();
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

  return {
    render: renderModal,
    show: showModal,
    open: openModal,
    refreshIfOpen: () => {
      if (modalOpen) showModal();
    },
  };
};
