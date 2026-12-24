import type { Plugin } from "@opencode/plugin/tui";
import type { JSX } from "@opentui/solid";
import { compactSidebar, type SidebarRow } from "../sidebar.tsx";
import {
  loadSplit,
  PRIMARY_GLYPH,
  type SkillCounts,
  type SkillRow,
  SUBAGENT_GLYPH,
} from "./usage.ts";

const collapsedSummary = (counts: SkillCounts): string => {
  const split = `${PRIMARY_GLYPH} ${counts.primary} / ${SUBAGENT_GLYPH} ${counts.subagent}`;
  return counts.catalog > 0
    ? `${split} of ${counts.catalog} loaded${counts.orphans > 0 ? ` +${counts.orphans}` : ""}`
    : `${split} loaded`;
};

const sidebarRows = (rows: ReadonlyArray<SkillRow>): ReadonlyArray<SidebarRow> =>
  rows.map((one) => ({ label: one.name, value: loadSplit(one) }));

export const skillsSidebar = (input: {
  readonly theme: Plugin.Context["theme"];
  readonly rows: () => ReadonlyArray<SkillRow>;
  readonly counts: () => SkillCounts;
  readonly open: () => boolean;
  readonly onToggle: () => void;
  readonly onOpenPanel: () => void;
}): JSX.Element => {
  const { theme, rows, counts, open, onToggle, onOpenPanel } = input;
  return compactSidebar({
    theme,
    title: "Skills",
    actionLabel: "see skill statistics",
    visible: () => rows().length > 0,
    collapsedSummary: () => collapsedSummary(counts()),
    rows: () => sidebarRows(rows()),
    open,
    onToggle,
    onOpenPanel,
  });
};
