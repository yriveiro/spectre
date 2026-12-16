import type { Plugin } from "@opencode/plugin/tui";
import { registerSidebarPanel } from "../sidebar.tsx";
import { subagentsBlade } from "./blade.tsx";
import { subagentsSidebar } from "./sidebar.tsx";
import { sessionUsage } from "./usage.ts";

export const PANEL = "spectre.subagents";

const VIEW = "subagents.view";

export const registerSubagents = (context: Plugin.Context): (() => void) => {
  const report = (sessionID: string) =>
    sessionUsage({
      rootID: context.data.session.root(sessionID),
      family: (id) => context.data.session.family(id),
      get: (id) => context.data.session.get(id),
      status: (id) => context.data.session.status(id),
      messages: (id) => context.data.session.message.list(id),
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
      }),
  });
};
