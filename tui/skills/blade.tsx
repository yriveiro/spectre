import type { SkillInfo } from "@opencode/client";
import type { Plugin } from "@opencode/plugin/tui";
import type { JSX } from "@opentui/solid";
import { createMemo } from "solid-js";
import { type BladePanel, blade, type SummaryLine } from "../blade.tsx";
import type { Column } from "../blade-layout.ts";
import { type SkillReport, type SkillRow, skillRows } from "./usage.ts";

const expandText = (row: SkillRow): string => {
  const head =
    row.description ??
    (row.inCatalog ? "No description." : "Loaded in this session, but not in the catalog.");
  if (row.loads === 0) return head;
  const parts = Object.entries(row.byTrigger)
    .filter(([, count]) => count > 0)
    .map(([trigger, count]) => `${trigger} ×${count}`)
    .join(" · ");
  return `${head} · loaded ×${row.loads} (${parts})`;
};

const COLUMNS: ReadonlyArray<Column<SkillRow>> = [
  { header: "skill", cell: (one) => one.name },
  {
    header: "status",
    width: 9,
    tone: (one) => (one.loads > 0 ? "base" : "faint"),
    cell: (one) => (one.loads > 0 ? "● loaded" : "○"),
  },
  {
    header: "loads",
    width: 6,
    align: "right",
    tone: (one) => (one.loads > 0 ? "base" : "faint"),
    cell: (one) => String(one.loads),
  },
  {
    header: "via",
    width: 10,
    hideBelow: 50,
    tone: "muted",
    cell: (one) => one.last ?? "—",
  },
];

export const skillMatches = (row: SkillRow, query: string): boolean =>
  `${row.id} ${row.name} ${row.description ?? ""}`.toLowerCase().includes(query);

const summaryLines = (rows: ReadonlyArray<SkillRow>, loads: number): ReadonlyArray<SummaryLine> => {
  const loadedCount = rows.filter((one) => one.loads > 0).length;
  const orphans = rows.filter((one) => one.loads > 0 && !one.inCatalog).length;
  const lines: Array<SummaryLine> = [
    { text: `Σ ${loadedCount}/${rows.length} skills loaded · ${loads} loads` },
  ];
  if (orphans > 0) {
    lines.push({
      text: `${orphans} loaded ${orphans === 1 ? "skill" : "skills"} not in catalog`,
      tone: "faint",
    });
  }
  lines.push({ text: "● loaded in this session · ○ available", tone: "faint" });
  return lines;
};

export const skillsBlade = (input: {
  readonly context: Plugin.Context;
  readonly panel: BladePanel;
  readonly catalog: () => ReadonlyArray<SkillInfo> | undefined;
  readonly report: () => SkillReport;
}): JSX.Element => {
  const context = input.context;
  const report = createMemo(() => input.report());
  const rows = createMemo(() => skillRows(input.catalog() ?? [], report()));

  return blade<SkillRow>({
    context,
    panel: input.panel,
    id: "spectre.skills",
    title: "Skills",
    subtitle: () => context.data.session.get(input.panel.sessionID)?.title ?? input.panel.sessionID,
    empty: () =>
      rows().length > 0
        ? undefined
        : input.catalog() === undefined
          ? "Loading skills…"
          : "No skills available here yet.",
    sections: () => [{ rows: rows() }],
    columns: COLUMNS,
    expand: expandText,
    filter: {
      placeholder: "Filter skills…",
      matches: skillMatches,
    },
    rowKey: (one) => one.id,
    summary: () => summaryLines(rows(), report().loads),
  });
};
