import type { Plugin } from "@opencode/plugin/tui";
import { createSignal } from "solid-js";
import { registerSidebarPanel } from "../sidebar.tsx";
import { subagentsBlade } from "./blade.tsx";
import { configSignature, type ProfileCatalog, profileRouting } from "./routing.ts";
import { subagentsSidebar } from "./sidebar.tsx";
import { type ProfileRouting, sessionUsage } from "./usage.ts";

export const PANEL = "spectre.subagents";

const VIEW = "subagents.view";

type CachedProfiles = {
  readonly profiles: ReadonlyArray<ProfileRouting>;
  readonly paths: ReadonlyArray<string>;
  readonly models: number;
  readonly signature: string;
};

const stale = (held: CachedProfiles | undefined, models: number): boolean =>
  held === undefined || held.models !== models || held.signature !== configSignature(held.paths);

const cached = (catalog: ProfileCatalog, models: number): CachedProfiles => ({
  profiles: catalog.profiles,
  paths: catalog.paths,
  models,
  signature: configSignature(catalog.paths),
});

export const registerSubagents = (context: Plugin.Context): (() => void) => {
  const cache = new Map<string, CachedProfiles>();
  const pending = new Set<string>();
  const [version, setVersion] = createSignal(0);

  const profiles = (sessionID: string): ReadonlyArray<ProfileRouting> => {
    void version();
    const session = context.data.session.get(sessionID);
    const directory = session?.location.directory ?? context.data.location.default().directory;
    const models = context.data.location.model.list(session?.location) ?? [];
    if (models.length === 0) {
      void context.data.location.model.sync(session?.location).catch(() => undefined);
    }
    const held = cache.get(directory);
    if (stale(held, models.length) && !pending.has(directory)) {
      pending.add(directory);
      void profileRouting(directory, models)
        .then((catalog) => {
          pending.delete(directory);
          cache.set(directory, cached(catalog, models.length));
          setVersion((at) => at + 1);
        })
        .catch(() => {
          pending.delete(directory);
        });
    }
    return held?.profiles ?? [];
  };

  const report = (sessionID: string) =>
    sessionUsage({
      rootID: context.data.session.root(sessionID),
      family: (id) => context.data.session.family(id),
      get: (id) => context.data.session.get(id),
      status: (id) => context.data.session.status(id),
      messages: (id) => context.data.session.message.list(id),
      profiles: profiles(sessionID),
    });

  return registerSidebarPanel({
    context,
    panel: PANEL,
    viewKey: VIEW,
    sidebar: (slot) =>
      subagentsSidebar({
        theme: context.theme,
        report: () => report(slot.sessionID()),
        open: slot.open,
        onToggle: slot.onToggle,
        onOpenPanel: slot.onOpenPanel,
      }),
    blade: (panel) =>
      subagentsBlade({
        context,
        panel,
        profiles: () => profiles(panel.sessionID),
      }),
  });
};
