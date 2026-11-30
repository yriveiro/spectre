import type { Plugin } from "@opencode/plugin/tui";
import type { JSX } from "@opentui/solid";
import { compactSidebar } from "../sidebar.tsx";
import { displayName, type Usage } from "./usage.ts";

export const toolsSidebar = (input: {
  readonly theme: Plugin.Context["theme"];
  readonly usage: () => Usage;
  readonly open: () => boolean;
  readonly onToggle: () => void;
  readonly onOpenPanel: () => void;
}): JSX.Element =>
  compactSidebar({
    theme: input.theme,
    title: "Tools",
    actionLabel: "see tools statistics",
    visible: () => input.usage().tools.length > 0,
    collapsedSummary: () => `${input.usage().totals.calls} calls`,
    rows: () =>
      input.usage().tools.map((one) => ({
        label: displayName(one.name),
        value: String(one.calls),
      })),
    open: input.open,
    onToggle: input.onToggle,
    onOpenPanel: input.onOpenPanel,
  });
