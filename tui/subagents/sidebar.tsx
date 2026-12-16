import type { Plugin } from "@opencode/plugin/tui";
import type { JSX } from "@opentui/solid";
import { compactSidebar } from "../sidebar.tsx";
import {
  cachedTokens,
  formatCost,
  formatTokens,
  newTokens,
  profileRowLabel,
  type SessionUsage,
  type TokenTotals,
  totalTokens,
} from "./usage.ts";

const usedRows = (report: SessionUsage) => report.rows.filter((one) => totalTokens(one.tokens) > 0);

/** `+` = new tokens, `↺` = cached tokens. */
const tokenSplit = (tokens: TokenTotals): string =>
  `+${formatTokens(newTokens(tokens))} ↺${formatTokens(cachedTokens(tokens))}`;

export const subagentsSidebar = (input: {
  readonly theme: Plugin.Context["theme"];
  readonly report: () => SessionUsage;
  readonly open: () => boolean;
  readonly onToggle: () => void;
  readonly onOpenPanel: () => void;
}): JSX.Element =>
  compactSidebar({
    theme: input.theme,
    title: "Spectre Profile",
    actionLabel: "see session statistics",
    visible: () => totalTokens(input.report().totals.tokens) > 0,
    collapsedSummary: () => {
      const now = input.report();
      return `${usedRows(now).length} · ${tokenSplit(now.totals.tokens)} ${formatCost(
        now.totals.cost,
      )}`;
    },
    rows: () =>
      usedRows(input.report()).map((row) => ({
        label: profileRowLabel(row),
        value: `${tokenSplit(row.tokens)} ${formatCost(row.cost)}`,
        marker: {
          text: row.running ? "●" : "○",
          tone: row.running ? "base" : "faint",
        },
        labelTone: row.running ? "base" : "muted",
        valueTone: row.running ? "base" : "muted",
      })),
    open: input.open,
    onToggle: input.onToggle,
    onOpenPanel: input.onOpenPanel,
  });
