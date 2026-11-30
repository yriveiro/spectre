import type { Plugin } from "@opencode/plugin/tui";
import type { JSX } from "@opentui/solid";
import { createMemo } from "solid-js";
import { type BladePanel, blade, type SummaryLine } from "../blade.tsx";
import { type Band, bar, type Column } from "../blade-layout.ts";
import {
  formatSavingsPercent,
  formatTokens,
  type SavingsHit,
  type SavingsOutcome,
  type SavingsReport,
  savingsUsage,
  type ToolSavings,
} from "./usage.ts";

const DETAIL_LINES = 4;
const LABEL_COLUMN = 10;
const LEGEND = "✓ saved · ↑ escalated · · pass-through";

const outcomeMark = (
  outcome: SavingsOutcome,
): { readonly text: string; readonly tone: "base" | "muted" | "faint" } => {
  switch (outcome) {
    case "saved":
      return { text: "✓", tone: "muted" };
    case "escalated":
      return { text: "↑", tone: "base" };
    case "pass-through":
      return { text: "·", tone: "faint" };
  }
};

const toolColumns = (peak: () => number): ReadonlyArray<Column<ToolSavings>> => [
  { header: "tool", cell: (one) => one.label },
  {
    header: "hits",
    width: 6,
    align: "right",
    tone: (one) => (one.hits > 0 ? "base" : "faint"),
    cell: (one) => String(one.hits),
  },
  {
    header: "saved",
    width: 7,
    align: "right",
    tone: (one) => (one.saved > 0 ? "base" : "faint"),
    cell: (one) => formatTokens(one.saved),
  },
  {
    header: "%",
    width: 6,
    hideBelow: 40,
    align: "right",
    tone: (one) => (one.saved > 0 ? "muted" : "faint"),
    cell: (one) => formatSavingsPercent(one.hits, one.raw, one.saved),
  },
  {
    header: "",
    width: 10,
    hideBelow: 52,
    tone: "muted",
    cell: (one) => bar(one.saved, peak(), 10),
  },
];

const HIT_COLUMNS: ReadonlyArray<Column<SavingsHit>> = [
  {
    header: "target",
    tone: (one) => (one.outcome === "saved" ? "base" : "muted"),
    cell: (one) => one.target,
  },
  {
    header: "raw",
    width: 7,
    align: "right",
    tone: "faint",
    cell: (one) => formatTokens(one.raw),
  },
  {
    header: "served",
    width: 7,
    hideBelow: 44,
    align: "right",
    tone: "faint",
    cell: (one) => formatTokens(one.served),
  },
  {
    header: "saved",
    width: 7,
    align: "right",
    cell: (one) => formatTokens(one.saved),
  },
  {
    header: "%",
    width: 6,
    hideBelow: 54,
    align: "right",
    tone: "muted",
    cell: (one) => formatSavingsPercent(1, one.raw, one.saved),
  },
];

const summaryLines = (now: SavingsReport): ReadonlyArray<SummaryLine> => {
  const pct = formatSavingsPercent(now.totals.hits, now.totals.raw, now.totals.saved);
  const pctPart = now.totals.hits > 0 ? ` (${pct})` : "";
  return [
    {
      text: `Σ ${now.activeTools}/${now.tools.length} tools · ${now.totals.hits} hits · ${formatTokens(now.totals.saved)} saved${pctPart}`,
    },
    {
      text: `raw ${formatTokens(now.totals.raw)} · served ${formatTokens(now.totals.served)} · ${now.totals.summarized} saved · ${now.totals.escalated} escalated`,
      tone: "faint",
    },
    { text: LEGEND, tone: "faint" },
  ];
};

const hitBands = (_row: ToolSavings, picked: SavingsHit | undefined): ReadonlyArray<Band> =>
  picked === undefined
    ? []
    : [
        { label: "target", value: picked.target },
        { label: "outcome", value: picked.detail },
      ];

export const savingsBlade = (input: {
  readonly context: Plugin.Context;
  readonly panel: BladePanel;
}): JSX.Element => {
  const context = input.context;

  const report = createMemo(() => {
    const boundary = context.data.session.get(input.panel.sessionID)?.revert?.messageID;
    return savingsUsage(context.data.session.message.list(input.panel.sessionID), boundary);
  });

  const peak = (): number => Math.max(0, ...report().tools.map((one) => one.saved));

  return blade<ToolSavings, SavingsHit>({
    context,
    panel: input.panel,
    id: "spectre.savings",
    title: "Savings breakdown",
    subtitle: () => context.data.session.get(input.panel.sessionID)?.title ?? input.panel.sessionID,
    empty: () => "No token-saving tools tracked yet.",
    sections: () => [{ header: "tool", rows: report().tools }],
    columns: toolColumns(peak),
    summary: () => summaryLines(report()),
    detail: {
      table: {
        rows: (row) => row.events,
        bandTitle: (row) => `▼ ${row.label} · ${row.hits} ${row.hits === 1 ? "hit" : "hits"}`,
        marker: (one) => outcomeMark(one.outcome),
        columns: HIT_COLUMNS,
      },
      bands: hitBands,
      cap: DETAIL_LINES,
      labelColumn: LABEL_COLUMN,
      indent: 2,
    },
  });
};
