import type { Board } from "./board";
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
};

const percentOf = (done: number, total: number): number =>
  total === 0 ? 0 : Math.round((100 * done) / total);

export const computeDashboard = (board: Board, knownSkills: ReadonlySet<string>): DashboardData => {
  const rows = readinessRows(board, knownSkills);
  const byId = new Map(rows.map((row) => [row.id, row]));
  const all = [...board.initiatives, ...board.epics, ...board.tasks];

  const initiatives = board.initiatives.map((initiative) => {
    const epics = board.epics.filter((epic) => epic.initiative === initiative.id);
    const epicIds = new Set(epics.map((epic) => epic.id));
    const liveEpics = epics.filter((epic) => epic.state !== "cancelled");
    const epicsDone = liveEpics.filter((epic) => epic.state === "done").length;
    const liveTasks = board.tasks.filter(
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

  return {
    totals: {
      initiatives: board.initiatives.length,
      epics: board.epics.length,
      tasks: board.tasks.length,
      done: all.filter((item) => item.state === "done").length,
      cancelled: all.filter((item) => item.state === "cancelled").length,
      ready: rows.filter((row) => row.ready).length,
    },
    initiatives,
    ready: rows,
  };
};
