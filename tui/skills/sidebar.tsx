import type { Plugin } from "@opencode/plugin/tui";
import type { JSX } from "@opentui/solid";
import { compactSidebar } from "../sidebar.tsx";
import type { SkillReport } from "./usage.ts";

export type SkillCounts = {
  readonly loaded: number;
  readonly total: number;
};

const collapsedSummary = (counts: SkillCounts): string =>
  counts.total > 0 ? `${counts.loaded}/${counts.total} loaded` : `${counts.loaded} loaded`;

const sidebarRows = (report: SkillReport) =>
  report.loaded.map((one) => ({ label: one.name, value: String(one.loads) }));

export const skillsSidebar = (input: {
  readonly theme: Plugin.Context["theme"];
  readonly report: () => SkillReport;
  readonly counts: () => SkillCounts;
  readonly open: () => boolean;
  readonly onToggle: () => void;
  readonly onOpenPanel: () => void;
}): JSX.Element => {
  const { theme, report, counts, open, onToggle, onOpenPanel } = input;
  const loadedNames = (): ReadonlyArray<{ label: string; value: string }> => sidebarRows(report());
  return compactSidebar({
    theme,
    title: "Skills",
    actionLabel: "see all skills",
    visible: () => report().loaded.length > 0 || counts().total > 0,
    collapsedSummary: () => collapsedSummary(counts()),
    rows: loadedNames,
    open,
    onToggle,
    onOpenPanel,
  });
};
