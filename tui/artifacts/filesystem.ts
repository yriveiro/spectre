/**
 * The artifact scope flow: browsing the filesystem, picking a scope, and
 * loading its artifacts. One cluster, so the scope loop and the loaders it
 * drives cannot drift apart.
 */
import type { DialogSelectAction, DialogSelectOption, Toast } from "@opencode/plugin/tui/context";
import type {
  ActiveLocationContext,
  ArtifactDialog,
  FilesystemChoice,
  ScopePickerChoice,
} from "./options.ts";
import {
  buildFilesystemOptions,
  buildScopePickerOptions,
  filterScopeOptions,
  scopeForDirectory,
} from "./options.ts";
import {
  type ArtifactListResult,
  type ArtifactScope,
  type ArtifactSummary,
  defaultHomeDirectory,
  folderNameOf,
  type ResolvedArtifactStore,
  resolveDirectoryPath,
} from "./server.ts";

type ScopeFlowContext = {
  readonly dialog: ArtifactDialog;
  readonly toast: Pick<Toast, "show">;
  readonly store: ResolvedArtifactStore;
  readonly activeDirectory: string;
  readonly formatPath: (path: string) => string;
  readonly isDisposed: () => boolean;
};

type FilesystemStepResult =
  | { readonly kind: "done"; readonly scope: ArtifactScope | undefined }
  | { readonly kind: "continue"; readonly cursor: string };

const filesystemActions = (
  flow: ScopeFlowContext,
  onDirect: (directory: string) => void,
  onPrompt: () => void,
): Array<DialogSelectAction<FilesystemChoice>> => [
  {
    bind: "ctrl+o",
    title: "Open artifacts",
    selection: "required",
    onTrigger: (choice) => {
      onDirect(choice.directory);
      flow.dialog.clear();
    },
  },
  ...(flow.dialog.prompt === undefined
    ? []
    : [
        {
          bind: "ctrl+g",
          title: "Go to path",
          selection: "none" as const,
          onTrigger: () => {
            onPrompt();
            flow.dialog.clear();
          },
        },
      ]),
];

const stepFilesystem = async (
  flow: ScopeFlowContext,
  cursor: string,
): Promise<FilesystemStepResult> => {
  const listing = await flow.store.listDirectories(cursor, flow.activeDirectory);
  if (flow.isDisposed()) return { kind: "done", scope: undefined };
  if (listing.status !== "ok") {
    flow.toast.show({ title: "Artifacts", message: listing.message, variant: "error" });
    return { kind: "done", scope: undefined };
  }

  let directDirectory: string | undefined;
  let promptRequested = false;
  const chosen = await flow.dialog.select({
    title: `Browse · ${flow.formatPath(listing.directory)}`,
    placeholder: "Filter folders (Enter opens folder, ctrl+o views its artifacts)...",
    options: buildFilesystemOptions(listing, flow.formatPath),
    actions: filesystemActions(
      flow,
      (dir) => {
        directDirectory = dir;
      },
      () => {
        promptRequested = true;
      },
    ),
  });

  if (flow.isDisposed()) return { kind: "done", scope: undefined };
  if (directDirectory !== undefined) {
    return { kind: "done", scope: scopeForDirectory(directDirectory, flow.activeDirectory) };
  }
  if (promptRequested && flow.dialog.prompt !== undefined) {
    const typed = await flow.dialog.prompt({
      title: "Jump to directory",
      placeholder: "/path/to/folder or ~/...",
      value: listing.directory,
    });
    const nextCursor =
      typed !== undefined && typed.trim().length > 0
        ? resolveDirectoryPath(typed, listing.directory, listing.home)
        : cursor;
    return { kind: "continue", cursor: nextCursor };
  }
  if (chosen === undefined) return { kind: "done", scope: undefined };
  if (chosen.kind === "choose") {
    return { kind: "done", scope: scopeForDirectory(chosen.directory, flow.activeDirectory) };
  }
  return { kind: "continue", cursor: chosen.directory };
};

const browseFilesystem = async (
  flow: ScopeFlowContext,
  startDirectory: string,
): Promise<ArtifactScope | undefined> => {
  for (let cursor = startDirectory; !flow.isDisposed(); ) {
    const outcome = await stepFilesystem(flow, cursor);
    if (outcome.kind === "done") return outcome.scope;
    cursor = outcome.cursor;
  }
  return undefined;
};

const resolvePickedChoice = async (
  flow: ScopeFlowContext,
  picked: ScopePickerChoice,
): Promise<ArtifactScope | undefined> => {
  if (picked.kind === "scope") return picked.scope;
  if (picked.kind === "browse") return browseFilesystem(flow, picked.directory);
  if (flow.dialog.prompt === undefined) return undefined;
  const typed = await flow.dialog.prompt({
    title: "Open directory",
    placeholder: "/path/to/project or ~/...",
    value: picked.directory,
  });
  return typed !== undefined && typed.trim().length > 0
    ? scopeForDirectory(typed, flow.activeDirectory)
    : undefined;
};

export const pickArtifactScope = async (
  flow: ScopeFlowContext,
  currentScope: ArtifactScope,
  currentDirectory: string,
): Promise<ArtifactScope | undefined> => {
  while (!flow.isDisposed()) {
    const projects = await flow.store.listProjects(flow.activeDirectory);
    if (flow.isDisposed()) return undefined;

    const options = buildScopePickerOptions({
      projects,
      currentScope,
      currentDirectory,
      activeDirectory: flow.activeDirectory,
      hasPrompt: flow.dialog.prompt !== undefined,
      formatPath: flow.formatPath,
    });
    const picked = await flow.dialog.select({
      title: "Select project or directory",
      placeholder: "Search projects, worktrees, or type /path...",
      options,
      search: (query, opts) => filterScopeOptions(query, opts, flow.activeDirectory),
    });

    if (flow.isDisposed() || picked === undefined) return undefined;
    const resolved = await resolvePickedChoice(flow, picked);
    if (resolved !== undefined) return resolved;
  }
  return undefined;
};

export type LoadedScopeList = {
  readonly active: ActiveLocationContext;
  readonly directory: string;
  readonly projectName: string;
  readonly effectiveSessionID: string | undefined;
  readonly items: ReadonlyArray<ArtifactSummary>;
};

export const loadScopeArtifacts = async (
  store: ResolvedArtifactStore,
  active: ActiveLocationContext,
  scope: ArtifactScope,
  toast: Pick<Toast, "show">,
  isDisposed: () => boolean,
): Promise<LoadedScopeList | undefined> => {
  const home = defaultHomeDirectory();
  if (scope.kind === "all") {
    const listed = await store.listAll(active.directory, active.sessionID);
    if (isDisposed()) return undefined;
    if (listed.status !== "ok") {
      reportNonOkList(listed, toast);
      return undefined;
    }
    return {
      active,
      directory: active.directory,
      projectName: "All projects",
      effectiveSessionID: active.sessionID,
      items: listed.items,
    };
  }

  const targetDir =
    scope.kind === "directory"
      ? resolveDirectoryPath(scope.directory, active.directory, home)
      : active.directory;
  const isCurrent =
    resolveDirectoryPath(targetDir, active.directory, home) ===
    resolveDirectoryPath(active.directory, active.directory, home);
  const effectiveSessionID = isCurrent ? active.sessionID : undefined;
  const listed = await store.list(targetDir, effectiveSessionID);
  if (isDisposed()) return undefined;
  if (listed.status !== "ok") {
    reportNonOkList(listed, toast);
    return undefined;
  }
  return {
    active,
    directory: targetDir,
    projectName: listed.projectName ?? listed.items[0]?.projectName ?? folderNameOf(targetDir),
    effectiveSessionID,
    items: listed.items,
  };
};

const reportNonOkList = (
  listed: Exclude<ArtifactListResult, { readonly status: "ok" }>,
  toast: Pick<Toast, "show">,
): void => {
  toast.show({
    title: "Artifacts",
    message:
      listed.status === "disabled"
        ? "Enable experimental.artifacts in opencode.json (or OPENCODE_FLAGS=artifacts) to view artifacts"
        : listed.message,
    variant: listed.status === "disabled" ? "warning" : "error",
  });
};
