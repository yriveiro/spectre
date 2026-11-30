import type { Plugin } from "@opencode/plugin/tui";
import { registerTranscriptSidebarPanel } from "../sidebar.tsx";
import { toolsBlade } from "./blade.tsx";
import { toolsSidebar } from "./sidebar.tsx";
import { toolUsage } from "./usage.ts";

export const PANEL = "spectre.tools";

const VIEW = "tools.view";

export const registerTools = (context: Plugin.Context): (() => void) =>
  registerTranscriptSidebarPanel({
    context,
    panel: PANEL,
    viewKey: VIEW,
    compute: toolUsage,
    sidebar: (slot) =>
      toolsSidebar({
        theme: context.theme,
        usage: slot.report,
        open: slot.open,
        onToggle: slot.onToggle,
        onOpenPanel: slot.onOpenPanel,
      }),
    blade: (panel) => toolsBlade({ context, panel }),
  });
