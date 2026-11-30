import type { Plugin } from "@opencode/plugin/tui";
import { registerTranscriptSidebarPanel } from "../sidebar.tsx";
import { savingsBlade } from "./blade.tsx";
import { savingsSidebar } from "./sidebar.tsx";
import { savingsUsage } from "./usage.ts";

export const PANEL = "spectre.savings";

const VIEW = "savings.view";

export const registerSavings = (context: Plugin.Context): (() => void) =>
  registerTranscriptSidebarPanel({
    context,
    panel: PANEL,
    viewKey: VIEW,
    compute: savingsUsage,
    sidebar: (slot) =>
      savingsSidebar({
        theme: context.theme,
        report: slot.report,
        open: slot.open,
        onToggle: slot.onToggle,
        onOpenPanel: slot.onOpenPanel,
      }),
    blade: (panel) => savingsBlade({ context, panel }),
  });
