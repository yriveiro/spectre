import type { SkillInfo } from "@opencode/client";
import type { Plugin } from "@opencode/plugin/tui";
import { registerSidebarPanel } from "../sidebar.tsx";
import { skillsBlade } from "./blade.tsx";
import { type SkillCounts, skillsSidebar } from "./sidebar.tsx";
import { skillRows, skillUsage } from "./usage.ts";

export const PANEL = "spectre.skills";

const VIEW = "skills.view";

export const registerSkills = (context: Plugin.Context): (() => void) => {
  const catalog = (sessionID: string): ReadonlyArray<SkillInfo> | undefined => {
    const session = context.data.session.get(sessionID);
    const skills = context.data.location.skill.list(session?.location);
    if (skills === undefined || skills.length === 0) {
      void context.data.location.skill.sync(session?.location).catch(() => undefined);
    }
    return skills;
  };

  const report = (sessionID: string) =>
    skillUsage(
      context.data.session.message.list(sessionID),
      context.data.session.get(sessionID)?.revert?.messageID,
    );

  const counts = (sessionID: string): SkillCounts => {
    const rows = skillRows(catalog(sessionID) ?? [], report(sessionID)).filter(
      (one) => one.inCatalog,
    );
    return {
      loaded: rows.filter((one) => one.loads > 0).length,
      total: rows.length,
    };
  };

  return registerSidebarPanel({
    context,
    panel: PANEL,
    viewKey: VIEW,
    sidebar: (slot) =>
      skillsSidebar({
        theme: context.theme,
        report: () => report(slot.sessionID()),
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
        report: () => report(panel.sessionID),
      }),
  });
};
