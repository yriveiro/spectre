import type { SkillInfo } from "@opencode/client";
import type { Plugin } from "@opencode/plugin/tui";
import { registerSidebarPanel } from "../sidebar.tsx";
import { skillsBlade } from "./blade.tsx";
import { skillsSidebar } from "./sidebar.tsx";
import { createSkillReportSource } from "./source.ts";
import { type SkillCounts, skillCounts, skillRows } from "./usage.ts";

export const PANEL = "spectre.skills";

const VIEW = "skills.view";

const locationKey = (
  location: { readonly directory: string; readonly workspaceID?: string } | undefined,
): string => (location === undefined ? "" : `${location.directory}\0${location.workspaceID ?? ""}`);

export const registerSkills = (context: Plugin.Context): (() => void) => {
  const requested = new Set<string>();
  const catalog = (sessionID: string): ReadonlyArray<SkillInfo> | undefined => {
    const location = context.data.session.get(sessionID)?.location;
    const skills = context.data.location.skill.list(location);
    if (skills === undefined) {
      const key = locationKey(location);
      if (!requested.has(key)) {
        requested.add(key);
        void context.data.location.skill.sync(location).catch(() => requested.delete(key));
      }
    }
    return skills;
  };

  const source = createSkillReportSource(context);
  const rows = (sessionID: string) => skillRows(catalog(sessionID), source.report(sessionID));

  const counts = (sessionID: string): SkillCounts =>
    skillCounts(catalog(sessionID), source.report(sessionID));

  const stop = registerSidebarPanel({
    context,
    panel: PANEL,
    viewKey: VIEW,
    sidebar: (slot) =>
      skillsSidebar({
        theme: context.theme,
        rows: () => rows(slot.sessionID()),
        counts: () => counts(slot.sessionID()),
        open: slot.open,
        onToggle: slot.onToggle,
        onOpenPanel: slot.onOpenPanel,
      }),
    blade: (panel) =>
      skillsBlade({
        context,
        panel,
        catalog: () => catalog(panel.sessionID),
        report: () => source.report(panel.sessionID),
      }),
  });
  return () => {
    stop();
    source.stop();
  };
};
