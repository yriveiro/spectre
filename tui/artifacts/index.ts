import type { KeymapCommand, Toast } from "@opencode/plugin/tui/context";
import { loadScopeArtifacts } from "./filesystem.ts";
import { type ControllerRuntime, runModalLoop } from "./modal.ts";
import { type BrowserOpener, createBrowserOpener, type OpenMode, type OpenResult } from "./open.ts";
import type { ActiveLocationContext, ArtifactDialog } from "./options.ts";
import {
  type ArtifactStore,
  type GalleryServer,
  type ResolvedArtifactStore,
  startGalleryServer,
  withStoreDefaults,
} from "./server.ts";

export {
  type BrowserOpener,
  type CommandResult,
  createBrowserOpener,
  type OpenerDeps,
  type OpenMode,
  type OpenResult,
  type RunCommandOptions,
  runCommand,
  systemBrowserCommand,
} from "./open.ts";
export {
  type ActiveLocationContext,
  type ArtifactDialog,
  type FilesystemChoice,
  formatRelativeTime,
  type ScopePickerChoice,
  searchArtifactOptions,
  toDialogOptions,
} from "./options.ts";
export {
  type ArtifactFile,
  type ArtifactListResult,
  type ArtifactReadResult,
  type ArtifactScope,
  type ArtifactStore,
  type ArtifactStoreClient,
  type ArtifactSummary,
  classifyClientFailure,
  createRequestHandler,
  type DirectoryEntry,
  type DirectoryListingResult,
  defaultHomeDirectory,
  folderNameOf,
  formatGalleryUrl,
  type GalleryServer,
  type GalleryUrlOptions,
  type KnownProjectSeed,
  type KnownSessionSeed,
  makeClientArtifactStore,
  normalizeSubpath,
  type ProjectTarget,
  parentDirectoryOf,
  parseArtifactsRequestScope,
  type ResolvedArtifactStore,
  resolveDirectoryPath,
  startGalleryServer,
  withStoreDefaults,
} from "./server.ts";

export type ArtifactsController = {
  readonly openModal: () => Promise<void>;
  readonly openGallery: () => Promise<void>;
  readonly dispose: () => void;
};

export const openToastOf = (
  label: string,
  outcome: OpenResult,
): { readonly message: string; readonly variant: "success" | "info" | "error" } => {
  if (outcome.status === "failed") return { message: outcome.problem, variant: "error" };
  if (outcome.via === "browse") {
    return { message: `${label} opened in Browse (tab ${outcome.tab})`, variant: "success" };
  }
  return outcome.fallbackReason !== undefined
    ? { message: `${label} opened in system browser (${outcome.fallbackReason})`, variant: "info" }
    : { message: `${label} opened in system browser`, variant: "success" };
};

export const artifactCommands = (
  onOpenModal: () => void,
  onOpenGallery: () => void,
): ReadonlyArray<KeymapCommand> => [
  {
    id: "spectre.artifacts.search",
    title: "Artifact Search",
    description:
      "Search published artifacts across projects or the filesystem and open them in Browse",
    group: "Spectre",
    palette: true,
    slash: { name: "artifact-search" },
    run: () => {
      onOpenModal();
    },
  },
  {
    id: "spectre.artifacts.gallery",
    title: "Artifact Gallery",
    description: "Open the interactive multi-project artifact gallery in Browse",
    group: "Spectre",
    palette: true,
    slash: { name: "artifact-gallery" },
    run: () => {
      onOpenGallery();
    },
  },
];

export const createArtifactsController = (input: {
  readonly store: ArtifactStore;
  readonly dialog: ArtifactDialog;
  readonly toast: Pick<Toast, "show">;
  readonly resolveContext: () => ActiveLocationContext;
  readonly formatPath?: ((path: string) => string) | undefined;
  readonly opener?: BrowserOpener;
  readonly startServer?: typeof startGalleryServer;
}): ArtifactsController => {
  const store = withStoreDefaults(input.store);
  const formatPath = input.formatPath ?? ((value: string) => value);
  const opener = input.opener ?? createBrowserOpener();
  const startServer = input.startServer ?? startGalleryServer;
  let server: GalleryServer | undefined;
  let lastSelectedID: string | undefined;
  let disposed = false;

  const ensureServer = (): GalleryServer | undefined => {
    if (disposed) return undefined;
    if (server === undefined) {
      server = startServer({ store, getContext: input.resolveContext });
    }
    return server;
  };

  const launchUrl = async (label: string, url: string, mode: OpenMode = "auto"): Promise<void> => {
    const toast = openToastOf(label, await opener.open(url, mode));
    if (!disposed) {
      input.toast.show({ title: "Artifacts", message: toast.message, variant: toast.variant });
    }
  };

  const runtime: ControllerRuntime = {
    store,
    dialog: input.dialog,
    toast: input.toast,
    resolveContext: input.resolveContext,
    formatPath,
    ensureServer,
    launchUrl,
    isDisposed: () => disposed,
    getLastSelectedID: () => lastSelectedID,
    setLastSelectedID: (id: string) => {
      lastSelectedID = id;
    },
  };

  const openGallery = async (): Promise<void> => {
    const ready = await loadScopeArtifacts(
      store,
      input.resolveContext(),
      { kind: "current" },
      input.toast,
      () => disposed,
    );
    const running = ready === undefined ? undefined : ensureServer();
    if (ready === undefined || running === undefined) return;
    const initialID =
      ready.items.find((item) => item.id === lastSelectedID)?.id ?? ready.items[0]?.id;
    await launchUrl("Artifact gallery", running.galleryUrl(initialID), "auto");
  };

  const openModal = (): Promise<void> => runModalLoop(runtime);

  return {
    openModal,
    openGallery,
    dispose: () => {
      disposed = true;
      server?.stop();
      server = undefined;
    },
  };
};
