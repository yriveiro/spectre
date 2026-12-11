/**
 * The artifact modal loop: the actions, targets, and iteration that open
 * one artifact or move to another scope. One cluster, so the loop and the
 * outcomes it dispatches cannot drift apart.
 */
import type { DialogSelectAction } from "@opencode/plugin/tui/context";
import {
  modalPlaceholderFor,
  searchArtifactOptions,
  toDialogOptions,
  type ArtifactDialog,
} from "./options.ts";
import {
  loadScopeArtifacts,
  pickArtifactScope,
  type LoadedScopeList,
} from "./filesystem.ts";
import type { BrowserOpener, OpenMode } from "./open.ts";
import {
  type ArtifactScope,
  type ArtifactSummary,
  type GalleryServer,
  type GalleryUrlOptions,
  type ResolvedArtifactStore,
} from "./server.ts";

type ModalTrigger =
  | {
      readonly type: "open";
      readonly kind: "standalone" | "system" | "gallery";
      readonly item: ArtifactSummary | undefined;
    }
  | { readonly type: "toggle-all" }
  | { readonly type: "pick-scope" };


const modalActions = (input: {
  readonly scope: ArtifactScope;
  readonly clear: () => void;
  readonly onTrigger: (trigger: ModalTrigger) => void;
}): ReadonlyArray<DialogSelectAction<ArtifactSummary>> => [
  {
    bind: "ctrl+d",
    title: "Standalone",
    selection: "required",
    onTrigger: (value) => {
      input.onTrigger({ type: "open", kind: "standalone", item: value });
      input.clear();
    },
  },
  {
    bind: "ctrl+o",
    title: "System browser",
    selection: "required",
    onTrigger: (value) => {
      input.onTrigger({ type: "open", kind: "system", item: value });
      input.clear();
    },
  },
  {
    bind: "ctrl+g",
    title: "Gallery",
    selection: "none",
    onTrigger: () => {
      input.onTrigger({ type: "open", kind: "gallery", item: undefined });
      input.clear();
    },
  },
  {
    bind: "ctrl+a",
    title: input.scope.kind === "all" ? "Current project" : "All projects",
    selection: "none",
    onTrigger: () => {
      input.onTrigger({ type: "toggle-all" });
      input.clear();
    },
  },
  {
    bind: "ctrl+f",
    title: "Switch project",
    selection: "none",
    onTrigger: () => {
      input.onTrigger({ type: "pick-scope" });
      input.clear();
    },
  },
];


const galleryOptionsForScope = (
  scope: ArtifactScope,
  resolvedDirectory: string,
): GalleryUrlOptions | undefined => {
  if (scope.kind === "all") return { scope: "all" };
  return scope.kind === "directory" ? { directory: resolvedDirectory } : undefined;
};


const targetForModalAction = (
  running: GalleryServer,
  kind: "standalone" | "system" | "gallery",
  value: ArtifactSummary | undefined,
  fallbackId: string | undefined,
  galleryOptions?: GalleryUrlOptions,
): { readonly label: string; readonly url: string; readonly mode: OpenMode } => {
  if (kind === "standalone" && value !== undefined) {
    return { label: value.title, url: running.standaloneUrl(value.id), mode: "auto" };
  }
  if (kind === "system" && value !== undefined) {
    return {
      label: value.title,
      url: running.galleryUrl(value.id, galleryOptions),
      mode: "system",
    };
  }
  return {
    label: "Artifact gallery",
    url: running.galleryUrl(fallbackId, galleryOptions),
    mode: "auto",
  };
};


const modalPlaceholderFor = (scope: ArtifactScope, hasItems: boolean): string => {
  if (hasItems) {
    return scope.kind === "all"
      ? "Search title, art_ id, project, entry, or session..."
      : "Search title, art_ id, entry, or session...";
  }
  return scope.kind === "all"
    ? "No artifacts published across any project yet"
    : "No artifacts in this project — ctrl+a all projects · ctrl+f switch project/path";
};


type ControllerRuntime = {
  readonly store: ResolvedArtifactStore;
  readonly dialog: ArtifactDialog;
  readonly toast: Pick<Toast, "show">;
  readonly resolveContext: () => ActiveLocationContext;
  readonly formatPath: (path: string) => string;
  readonly ensureServer: () => GalleryServer | undefined;
  readonly launchUrl: (label: string, url: string, mode?: OpenMode) => Promise<void>;
  readonly isDisposed: () => boolean;
  readonly getLastSelectedID: () => string | undefined;
  readonly setLastSelectedID: (id: string) => void;
};


type ModalIterationOutcome =
  | { readonly kind: "done" }
  | { readonly kind: "continue"; readonly scope: ArtifactScope };


const openFromTrigger = async (
  runtime: ControllerRuntime,
  ready: LoadedScopeList,
  scope: ArtifactScope,
  trigger: Extract<ModalTrigger, { readonly type: "open" }>,
): Promise<void> => {
  if (trigger.item !== undefined) runtime.setLastSelectedID(trigger.item.id);
  const running = runtime.ensureServer();
  if (running === undefined) return;
  const target = targetForModalAction(
    running,
    trigger.kind,
    trigger.item,
    runtime.getLastSelectedID() ?? ready.items[0]?.id,
    galleryOptionsForScope(scope, ready.directory),
  );
  await runtime.launchUrl(target.label, target.url, target.mode);
};


const dispatchModalOutcome = async (
  runtime: ControllerRuntime,
  ready: LoadedScopeList,
  scope: ArtifactScope,
  trigger: ModalTrigger | undefined,
  selected: ArtifactSummary | undefined,
): Promise<ModalIterationOutcome> => {
  if (trigger?.type === "toggle-all") {
    return {
      kind: "continue",
      scope: scope.kind === "all" ? { kind: "current" } : { kind: "all" },
    };
  }
  if (trigger?.type === "pick-scope") {
    const next = await pickArtifactScope(
      { ...runtime, activeDirectory: ready.active.directory },
      scope,
      ready.directory,
    );
    return { kind: "continue", scope: next ?? scope };
  }
  if (trigger?.type === "open") {
    await openFromTrigger(runtime, ready, scope, trigger);
    return { kind: "done" };
  }

  const running = selected === undefined ? undefined : runtime.ensureServer();
  if (selected !== undefined && running !== undefined) {
    runtime.setLastSelectedID(selected.id);
    const galleryOpts = galleryOptionsForScope(scope, ready.directory);
    await runtime.launchUrl(selected.title, running.galleryUrl(selected.id, galleryOpts), "auto");
  }
  return { kind: "done" };
};


const runModalIteration = async (
  runtime: ControllerRuntime,
  scope: ArtifactScope,
): Promise<ModalIterationOutcome> => {
  const active = runtime.resolveContext();
  const ready = await loadScopeArtifacts(
    runtime.store,
    active,
    scope,
    runtime.toast,
    runtime.isDisposed,
  );
  if (ready === undefined) {
    if (scope.kind === "current" || runtime.isDisposed()) return { kind: "done" };
    const recovered = await pickArtifactScope(
      { ...runtime, activeDirectory: active.directory },
      scope,
      active.directory,
    );
    return recovered === undefined ? { kind: "done" } : { kind: "continue", scope: recovered };
  }

  const options = toDialogOptions(ready.items, ready.effectiveSessionID, Date.now(), {
    showProject: scope.kind === "all",
  });
  const lastID = runtime.getLastSelectedID();
  let trigger: ModalTrigger | undefined;
  const selected = await runtime.dialog.select({
    title: scope.kind === "all" ? "Artifacts · All projects" : `Artifacts · ${ready.projectName}`,
    placeholder: modalPlaceholderFor(scope, options.length > 0),
    options,
    current: options.find((option) => option.value.id === lastID)?.value,
    search: searchArtifactOptions,
    actions: modalActions({
      scope,
      clear: () => runtime.dialog.clear(),
      onTrigger: (next) => {
        trigger = next;
      },
    }),
  });

  if (runtime.isDisposed()) return { kind: "done" };
  return dispatchModalOutcome(runtime, ready, scope, trigger, selected);
};


export const runModalLoop = async (runtime: ControllerRuntime): Promise<void> => {
  let scope: ArtifactScope = { kind: "current" };
  while (!runtime.isDisposed()) {
    const step = await runModalIteration(runtime, scope);
    if (step.kind === "done") return;
    scope = step.scope;
  }
};

