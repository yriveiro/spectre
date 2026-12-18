import type { SkillInfo } from "@opencode/client";
import type { Plugin } from "@opencode/plugin/tui";
import type { JSX } from "@opentui/solid";
import { createMemo } from "solid-js";
import { type BladePanel, blade, type SummaryLine } from "../blade.tsx";
import type { Column } from "../blade-layout.ts";
import {
  type SkillReport,
  type SkillRow,
  type SkillTrigger,
  skillCounts,
  skillRows,
} from "./usage.ts";

const DETAIL_LINES = 4;
const LABEL_COLUMN = 10;
const TRIGGERS: ReadonlyArray<SkillTrigger> = ["tool", "prompt", "direct"];

const viaCell = (one: SkillRow): string =>
  TRIGGERS.filter((trigger) => one.byTrigger[trigger] > 0)
    .map((trigger) => `${trigger} ×${one.byTrigger[trigger]}`)
    .join(" · ");

const COLUMNS: ReadonlyArray<Column<SkillRow>> = [
  { header: "skill", cell: (one) => one.name },
  {
    header: "loads",
    width: 5,
    align: "right",
    cell: (one) => String(one.loads),
  },
  {
    header: "via",
    width: { min: 5, max: 28 },
    align: "left",
    hideBelow: 52,
    tone: "muted",
    cell: viaCell,
  },
];

export const skillMatches = (row: SkillRow, query: string): boolean =>
  `${row.id} ${row.name} ${row.description ?? ""}`.toLowerCase().includes(query);

const summaryLines = (
  catalog: ReadonlyArray<SkillInfo> | undefined,
  report: SkillReport,
): ReadonlyArray<SummaryLine> => {
  const counts = skillCounts(catalog, report);
  const lines: Array<SummaryLine> = [
    {
      text:
        catalog !== undefined && counts.catalog > 0
          ? `Σ ${counts.inCatalog}/${counts.catalog} catalog skills loaded · ${report.loads} loads`
          : `Σ ${counts.loaded} loaded · ${report.loads} loads`,
    },
  ];
  if (counts.orphans > 0) {
    lines.push({
      text: `${counts.orphans} loaded ${counts.orphans === 1 ? "skill" : "skills"} not in catalog`,
      tone: "faint",
    });
  }
  lines.push({
    text: "tool = skill call · prompt = attachment · direct = host",
    tone: "faint",
  });
  return lines;
};

export const skillsBlade = (input: {
  readonly context: Plugin.Context;
  readonly panel: BladePanel;
  readonly catalog: () => ReadonlyArray<SkillInfo> | undefined;
  readonly report: () => SkillReport;
}): JSX.Element => {
  const context = input.context;
  const catalog = createMemo(() => input.catalog());
  const report = createMemo(() => input.report());
  const rows = createMemo(() => skillRows(catalog(), report()));

  return blade<SkillRow>({
    context,
    panel: input.panel,
    id: "spectre.skills",
    title: "Skills",
    subtitle: () => context.data.session.get(input.panel.sessionID)?.title ?? input.panel.sessionID,
    empty: () => (rows().length > 0 ? undefined : "No skills loaded in this session yet."),
    sections: () => [{ rows: rows() }],
    columns: COLUMNS,
    filter: {
      placeholder: "Filter loaded skills…",
      matches: skillMatches,
    },
    summary: () => summaryLines(catalog(), report()),
    detail: {
      bands: (row) => [
        {
          label: "about",
          value:
            row.description ??
            (catalog() !== undefined && !row.inCatalog
              ? "Loaded in this session, not in the catalog."
              : "No description."),
        },
      ],
      cap: DETAIL_LINES,
      labelColumn: LABEL_COLUMN,
      indent: 2,
    },
  });
};
