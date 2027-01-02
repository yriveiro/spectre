import { type Board, filterBoardByInitiative } from "./board";
import { type ReadinessRow, readinessRows } from "./readiness";

export type InitiativeProgress = {
  readonly id: string;
  readonly title: string;
  readonly state: Board["initiatives"][number]["state"];
  readonly percent: number;
  readonly epicsTotal: number;
  readonly epicsDone: number;
  readonly tasksTotal: number;
  readonly tasksDone: number;
  readonly ready: ReadonlyArray<string>;
  readonly blocked: ReadonlyArray<{
    readonly id: string;
    readonly reasons: ReadonlyArray<string>;
  }>;
};

export type StalledClaim = {
  readonly id: string;
  readonly sessionID: string;
  readonly workerSessionID?: string;
  readonly worktree?: string;
  readonly claimedAt: string;
  readonly ageMinutes: number;
};

export type DashboardData = {
  readonly totals: {
    readonly initiatives: number;
    readonly epics: number;
    readonly tasks: number;
    readonly done: number;
    readonly cancelled: number;
    readonly ready: number;
  };
  readonly initiatives: ReadonlyArray<InitiativeProgress>;
  readonly ready: ReadonlyArray<ReadinessRow>;
  readonly stalled: ReadonlyArray<StalledClaim>;
};

const DEFAULT_STALE_MINUTES = 45;

const percentOf = (done: number, total: number): number =>
  total === 0 ? 0 : Math.round((100 * done) / total);

const stalledClaims = (
  items: ReadonlyArray<
    Board["initiatives"][number] | Board["epics"][number] | Board["tasks"][number]
  >,
  staleAfterMinutes: number,
  now: number,
): StalledClaim[] => {
  const thresholdMs = Math.max(0, staleAfterMinutes) * 60_000;
  const out: StalledClaim[] = [];
  for (const item of items) {
    if (item.state !== "claimed" || item.claim === undefined) continue;
    const claimedMs = Date.parse(item.claim.claimedAt);
    if (!Number.isFinite(claimedMs)) continue;
    const elapsedMs = now - claimedMs;
    if (elapsedMs < thresholdMs) continue;
    out.push({
      id: item.id,
      sessionID: item.claim.sessionID,
      ...(item.claim.workerSessionID === undefined
        ? {}
        : { workerSessionID: item.claim.workerSessionID }),
      ...(item.claim.worktree === undefined ? {} : { worktree: item.claim.worktree }),
      claimedAt: item.claim.claimedAt,
      ageMinutes: Math.floor(elapsedMs / 60_000),
    });
  }
  return out.toSorted((left, right) => left.id.localeCompare(right.id));
};

export const computeDashboard = (
  board: Board,
  knownSkills: ReadonlySet<string>,
  options?: {
    readonly initiative?: string;
    readonly staleAfterMinutes?: number;
    readonly now?: number;
  },
): DashboardData => {
  const allRows = readinessRows(board, knownSkills);
  const byId = new Map(allRows.map((row) => [row.id, row]));
  const scoped =
    options?.initiative === undefined ? board : filterBoardByInitiative(board, options.initiative);
  const all = [...scoped.initiatives, ...scoped.epics, ...scoped.tasks];
  const scopedIds = new Set<string>(all.map((item) => item.id));
  const rows =
    options?.initiative === undefined ? allRows : allRows.filter((row) => scopedIds.has(row.id));

  const initiatives = scoped.initiatives.map((initiative) => {
    const epics = scoped.epics.filter((epic) => epic.initiative === initiative.id);
    const epicIds = new Set(epics.map((epic) => epic.id));
    const liveEpics = epics.filter((epic) => epic.state !== "cancelled");
    const epicsDone = liveEpics.filter((epic) => epic.state === "done").length;
    const liveTasks = scoped.tasks.filter(
      (task) => epicIds.has(task.epic) && task.state !== "cancelled",
    );
    const tasksDone = liveTasks.filter((task) => task.state === "done").length;
    const percent =
      liveTasks.length > 0
        ? percentOf(tasksDone, liveTasks.length)
        : liveEpics.length > 0
          ? percentOf(epicsDone, liveEpics.length)
          : initiative.state === "done"
            ? 100
            : 0;
    const ready: string[] = [];
    const blocked: InitiativeProgress["blocked"][number][] = [];
    for (const task of liveTasks) {
      const row = byId.get(task.id);
      if (row?.ready === true) ready.push(task.id);
      else if (task.state === "open" || task.state === "claimed") {
        blocked.push({ id: task.id, reasons: row === undefined ? ["unknown"] : [...row.reasons] });
      }
    }
    return {
      id: initiative.id,
      title: initiative.title,
      state: initiative.state,
      percent,
      epicsTotal: liveEpics.length,
      epicsDone,
      tasksTotal: liveTasks.length,
      tasksDone,
      ready,
      blocked,
    };
  });

  const staleAfterMinutes = options?.staleAfterMinutes ?? DEFAULT_STALE_MINUTES;
  const now = options?.now ?? Date.now();
  return {
    totals: {
      initiatives: scoped.initiatives.length,
      epics: scoped.epics.length,
      tasks: scoped.tasks.length,
      done: all.filter((item) => item.state === "done").length,
      cancelled: all.filter((item) => item.state === "cancelled").length,
      ready: rows.filter((row) => row.kind === "task" && row.ready).length,
    },
    initiatives,
    ready: rows,
    stalled: stalledClaims(all, staleAfterMinutes, now),
  };
};
