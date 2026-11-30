import type { Plugin } from "@opencode/plugin/tui";
import type { JSX } from "@opentui/solid";
import { compactSidebar } from "../sidebar.tsx";
import { formatSavingsPercent, formatTokens, type SavingsReport } from "./usage.ts";

const activeRows = (report: SavingsReport) => report.tools.filter((one) => one.hits > 0);

export const savingsSidebar = (input: {
  readonly theme: Plugin.Context["theme"];
  readonly report: () => SavingsReport;
  readonly open: () => boolean;
  readonly onToggle: () => void;
  readonly onOpenPanel: () => void;
}): JSX.Element =>
  compactSidebar({
    theme: input.theme,
    title: "Savings",
    actionLabel: "see savings statistics",
    visible: () => input.report().totals.hits > 0,
    collapsedSummary: () => {
      const now = input.report();
      const pct = formatSavingsPercent(now.totals.hits, now.totals.raw, now.totals.saved);
      return `${now.activeTools} · ${formatTokens(now.totals.saved)} · ${pct}`;
    },
    rows: () =>
      activeRows(input.report()).map((one) => ({
        label: one.label,
        value: `${formatTokens(one.saved)} ${formatSavingsPercent(one.hits, one.raw, one.saved)}`,
      })),
    open: input.open,
    onToggle: input.onToggle,
    onOpenPanel: input.onOpenPanel,
  });
