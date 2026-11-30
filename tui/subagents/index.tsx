import type { Plugin } from "@opencode/plugin/tui";
import { createSignal } from "solid-js";
import { registerSidebarPanel } from "../sidebar.tsx";
import { subagentsBlade } from "./blade.tsx";
import { profileRouting } from "./routing.ts";
import { subagentsSidebar } from "./sidebar.tsx";
import { type ProfileRouting, sessionUsage } from "./usage.ts";

export const PANEL = "spectre.subagents";

const VIEW = "subagents.view";

export const registerSubagents = (context: Plugin.Context): (() => void) => {
  const cache = new Map<string, ReadonlyArray<ProfileRouting>>();
  const counts = new Map<string, number>();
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
    if (counts.get(directory) !== models.length && !pending.has(directory)) {
      pending.add(directory);
      void profileRouting(directory, models)
        .then((list) => {
          pending.delete(directory);
          counts.set(directory, models.length);
          cache.set(directory, list);
          setVersion((at) => at + 1);
        })
        .catch(() => {
          pending.delete(directory);
        });
    }
    return cache.get(directory) ?? [];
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
