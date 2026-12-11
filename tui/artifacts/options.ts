/**
 * The artifact option builders: the dialog rows, search filters, scope
 * pickers, and the labels they show. One cluster, so every surface that
 * lists artifacts reads the same rows.
 */
import type {
  Dialog,
  DialogPromptOptions,
  DialogSelectOption,
  DialogSelectOptions,
} from "@opencode/plugin/tui/context";
import {
  type ArtifactScope,
  type ArtifactSummary,
  type DirectoryListingResult,
  defaultHomeDirectory,
  folderNameOf,
  type ProjectTarget,
  resolveDirectoryPath,
} from "./server.ts";

export type ActiveLocationContext = {
  readonly directory: string;
  readonly sessionID?: string | undefined;
};

export type ArtifactDialog = Pick<Dialog, "clear"> & {
  readonly select: <Value>(options: DialogSelectOptions<Value>) => Promise<Value | undefined>;
  readonly prompt?: (options: DialogPromptOptions) => Promise<string | undefined>;
};

export type ScopePickerChoice =
  | { readonly kind: "scope"; readonly scope: ArtifactScope }
  | { readonly kind: "browse"; readonly directory: string }
  | { readonly kind: "prompt"; readonly directory: string };

export type FilesystemChoice =
  | { readonly kind: "choose"; readonly directory: string }
  | { readonly kind: "navigate"; readonly directory: string };

export const formatRelativeTime = (updatedAt: number, now = Date.now()): string => {
  const seconds = Math.floor(Math.max(0, now - updatedAt) / 1_000);
  if (seconds < 60) return "just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(updatedAt).toISOString().slice(0, 10);
};

const projectBadgeOf = (item: ArtifactSummary, showProject: boolean): string | undefined => {
  if (!showProject) return undefined;
  if (item.projectName !== undefined) return item.projectName;
  return item.projectDirectory === undefined ? undefined : folderNameOf(item.projectDirectory);
};

const toSelectOption = (
  item: ArtifactSummary,
  now: number,
  activeSessionID?: string,
  showProject = false,
): DialogSelectOption<ArtifactSummary> => {
  const isCurrentSession = activeSessionID !== undefined && item.sessionID === activeSessionID;
  const showOtherSession =
    !isCurrentSession && item.sessionTitle !== undefined && item.sessionTitle.length > 0;
  const footerParts = [
    item.provider === "local" ? undefined : item.provider,
    projectBadgeOf(item, showProject),
    isCurrentSession ? "current" : undefined,
    formatRelativeTime(item.updatedAt, now),
  ].filter((part): part is string => part !== undefined);

  return {
    title: item.title,
    value: item,
    description: showOtherSession
      ? `${item.id} · ${item.sessionTitle} · ${item.entry}`
      : `${item.id} · ${item.entry}`,
    footer: footerParts.join(" · "),
  };
};

export const toDialogOptions = (
  items: ReadonlyArray<ArtifactSummary>,
  activeSessionID?: string,
  now = Date.now(),
  options?: { readonly showProject?: boolean | undefined },
): ReadonlyArray<DialogSelectOption<ArtifactSummary>> => {
  const showProject = options?.showProject === true;
  if (activeSessionID === undefined) {
    return items.map((item) => toSelectOption(item, now, undefined, showProject));
  }
  const inSession = items
    .filter((item) => item.sessionID === activeSessionID)
    .map((item) => toSelectOption(item, now, activeSessionID, showProject));
  const rest = items
    .filter((item) => item.sessionID !== activeSessionID)
    .map((item) => toSelectOption(item, now, activeSessionID, showProject));
  return [...inSession, ...rest];
};

export const searchArtifactOptions = (
  query: string,
  options: ReadonlyArray<DialogSelectOption<ArtifactSummary>>,
): ReadonlyArray<DialogSelectOption<ArtifactSummary>> => {
  const normalized = query.trim().toLowerCase();
  if (normalized.length === 0) return options;

  const tokens = normalized.split(/\s+/).filter(Boolean);
  return options
    .filter((option) => {
      const haystack = [
        option.title,
        option.description ?? "",
        option.footer ?? "",
        option.value.id,
        option.value.provider,
        option.value.sessionID ?? "",
        option.value.sessionTitle ?? "",
        option.value.projectName ?? "",
        option.value.projectDirectory ?? "",
      ]
        .join(" ")
        .toLowerCase();
      return tokens.every((token) => haystack.includes(token));
    })
    .toSorted((left, right) => {
      const leftPrefix =
        left.title.toLowerCase().startsWith(normalized) ||
        left.value.id.toLowerCase().startsWith(normalized);
      const rightPrefix =
        right.title.toLowerCase().startsWith(normalized) ||
        right.value.id.toLowerCase().startsWith(normalized);
      return Number(rightPrefix) - Number(leftPrefix);
    });
};

export const scopeForDirectory = (rawDirectory: string, activeDirectory: string): ArtifactScope => {
  const home = defaultHomeDirectory();
  const target = resolveDirectoryPath(rawDirectory, activeDirectory, home);
  const active = resolveDirectoryPath(activeDirectory, activeDirectory, home);
  return target === active ? { kind: "current" } : { kind: "directory", directory: target };
};

const isPathLikeQuery = (raw: string): boolean =>
  raw.startsWith("/") ||
  raw.startsWith("~") ||
  raw.startsWith("./") ||
  raw.startsWith("../") ||
  raw === ".." ||
  /^[A-Za-z]:[\\/]/u.test(raw);

export const filterScopeOptions = (
  query: string,
  options: ReadonlyArray<DialogSelectOption<ScopePickerChoice>>,
  activeDirectory: string,
): ReadonlyArray<DialogSelectOption<ScopePickerChoice>> => {
  const trimmed = query.trim();
  if (trimmed.length === 0) return options;
  const tokens = trimmed.toLowerCase().split(/\s+/).filter(Boolean);
  const matched = options.filter((option) => {
    const hay = `${option.title} ${option.description ?? ""} ${option.footer ?? ""}`.toLowerCase();
    return tokens.every((token) => hay.includes(token));
  });
  if (!isPathLikeQuery(trimmed)) return matched;
  return [
    ...matched,
    {
      title: `Open path: ${trimmed}`,
      description: resolveDirectoryPath(trimmed, activeDirectory, defaultHomeDirectory()),
      footer: "path",
      value: { kind: "scope", scope: scopeForDirectory(trimmed, activeDirectory) },
    },
  ];
};

export const buildFilesystemOptions = (
  listing: Extract<DirectoryListingResult, { readonly status: "ok" }>,
  formatPath: (path: string) => string,
): Array<DialogSelectOption<FilesystemChoice>> => {
  const options: Array<DialogSelectOption<FilesystemChoice>> = [
    {
      title: "Use this directory",
      description: formatPath(listing.directory),
      footer: "open artifacts",
      value: { kind: "choose", directory: listing.directory },
    },
  ];
  if (listing.parent !== undefined) {
    options.push({
      title: "..",
      description: formatPath(listing.parent),
      footer: "parent",
      value: { kind: "navigate", directory: listing.parent },
    });
  }
  if (listing.home !== undefined && listing.home !== listing.directory) {
    options.push({
      title: "~",
      description: formatPath(listing.home),
      footer: "home",
      value: { kind: "navigate", directory: listing.home },
    });
  }
  for (const entry of listing.entries) {
    options.push({
      title: `${entry.name}/`,
      description: formatPath(entry.directory),
      footer: "folder",
      value: { kind: "navigate", directory: entry.directory },
    });
  }
  return options;
};

export const projectFooterLabel = (
  proj: ProjectTarget,
  currentScope: ArtifactScope,
  selectedDir: string | undefined,
  activeDirectory: string,
): string | undefined => {
  const home = defaultHomeDirectory();
  const isSelected =
    (currentScope.kind === "current" && proj.isCurrent) ||
    (selectedDir !== undefined &&
      resolveDirectoryPath(proj.directory, activeDirectory, home) === selectedDir);
  const roleLabel =
    proj.kind === "worktree" ? "worktree" : proj.kind === "custom" ? "custom" : undefined;
  const parts = [
    roleLabel,
    proj.isCurrent ? "current" : undefined,
    isSelected && !proj.isCurrent ? "selected" : undefined,
  ].filter((part): part is string => part !== undefined);
  return parts.length > 0 ? parts.join(" · ") : undefined;
};

export const buildScopePickerOptions = (input: {
  readonly projects: ReadonlyArray<ProjectTarget>;
  readonly currentScope: ArtifactScope;
  readonly currentDirectory: string;
  readonly activeDirectory: string;
  readonly hasPrompt: boolean;
  readonly formatPath: (path: string) => string;
}): Array<DialogSelectOption<ScopePickerChoice>> => {
  const home = defaultHomeDirectory();
  const selectedDir =
    input.currentScope.kind === "directory"
      ? resolveDirectoryPath(input.currentScope.directory, input.activeDirectory, home)
      : undefined;

  const options: Array<DialogSelectOption<ScopePickerChoice>> = [
    {
      title: "All projects",
      description: "Show published canvases across every project",
      footer: input.currentScope.kind === "all" ? "selected" : "all",
      value: { kind: "scope", scope: { kind: "all" } },
    },
    {
      title: "Browse filesystem…",
      description: input.formatPath(input.currentDirectory),
      footer: "folders",
      value: { kind: "browse", directory: input.currentDirectory },
    },
  ];
  if (input.hasPrompt) {
    options.push({
      title: "Enter path…",
      description: "Type or paste any directory path on disk",
      footer: "path",
      value: { kind: "prompt", directory: input.currentDirectory },
    });
  }
  for (const proj of input.projects) {
    options.push({
      title: proj.name,
      description: input.formatPath(proj.directory),
      footer: projectFooterLabel(proj, input.currentScope, selectedDir, input.activeDirectory),
      value: {
        kind: "scope",
        scope: proj.isCurrent
          ? { kind: "current" }
          : { kind: "directory", directory: proj.directory },
      },
    });
  }
  return options;
};
