import type { Plugin } from "@opencode/plugin/tui";
import type { JSX } from "@opentui/solid";
import { compactSidebar, type SidebarRow } from "../sidebar.tsx";
import type { SkillCounts, SkillRow } from "./usage.ts";

const collapsedSummary = (counts: SkillCounts): string =>
  counts.catalog > 0
    ? `${counts.inCatalog}/${counts.catalog} loaded${counts.orphans > 0 ? ` +${counts.orphans}` : ""}`
    : `${counts.loaded} loaded`;

const sidebarRows = (rows: ReadonlyArray<SkillRow>): ReadonlyArray<SidebarRow> =>
  rows.map((one) => ({ label: one.name, value: `×${one.loads}` }));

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
