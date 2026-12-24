import type { Plugin } from "@opencode/plugin/tui";
import { createSignal } from "solid-js";
import { SpectreRpc } from "#rpc";
import { type SkillReport, skillUsageByFamily, skillUsageFromStatistics } from "./usage.ts";

export type SkillReportSource = {
  readonly report: (sessionID: string) => SkillReport;
  readonly stop: () => void;
};

export const createSkillReportSource = (context: Plugin.Context): SkillReportSource => {
  const rpc =
    typeof context.client?.rpc === "function" ? context.client.rpc(SpectreRpc) : undefined;
  const [statistics, setStatistics] = createSignal<Readonly<Record<string, SkillReport>>>({});
  const resolved = new Set<string>();
  const pending = new Set<string>();
  const unavailable = new Set<string>();

  const rootOf = (sessionID: string): string => {
    const resolveRoot = context.data.session.root;
    return typeof resolveRoot === "function" ? resolveRoot(sessionID) : sessionID;
  };

  const familyOf = (root: string): ReadonlyArray<string> => {
    const family = context.data.session.family;
    if (typeof family !== "function") return [root];
    const members = family(root);
    return members.includes(root) ? members : [root, ...members];
  };

  const fallbackReport = (root: string): SkillReport =>
    skillUsageByFamily(
      familyOf(root).map((id) => {
        const info = context.data.session.get(id);
        return {
          origin: id === root ? ("primary" as const) : ("subagent" as const),
          messages: context.data.session.message.list(id),
          ...(info?.revert?.messageID === undefined ? {} : { boundary: info.revert.messageID }),
        };
      }),
    );

  const requestStatistics = (root: string): void => {
    if (rpc === undefined || resolved.has(root) || pending.has(root) || unavailable.has(root)) {
      return;
    }
    const directory = context.data.session.get(root)?.location?.directory;
    const options = directory === undefined ? undefined : { location: { directory } };
    pending.add(root);
    void rpc
      .skillStatistics({ sessionID: root }, options)
      .then((stats) => {
        resolved.add(root);
        const next = skillUsageFromStatistics(stats);
        setStatistics((previous) => ({ ...previous, [root]: next }));
      })
      .catch(() => {
        unavailable.add(root);
      })
      .finally(() => {
        pending.delete(root);
      });
  };

  const invalidateStatistics = (root: string): void => {
    resolved.delete(root);
    unavailable.delete(root);
    setStatistics((previous) => {
      if (!(root in previous)) return previous;
      const next = { ...previous };
      delete next[root];
      return next;
    });
  };

  const stop =
    rpc?.events?.on?.("skillStatisticsChanged", (event) => {
      invalidateStatistics(event.data.rootSessionID);
    }) ?? (() => undefined);

  const report = (sessionID: string): SkillReport => {
    const root = rootOf(sessionID);
    const stored = statistics()[root];
    if (stored !== undefined && stored.loaded.length > 0) return stored;
    const fallback = fallbackReport(root);
    if (stored === undefined) requestStatistics(root);
    return fallback;
  };

  return {
    report,
    stop: () => {
      stop();
    },
  };
};
