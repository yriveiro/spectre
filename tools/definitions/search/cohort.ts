import type { UsageRecord } from "./measure";

export const MIN_SESSIONS = 8;
export const MIN_READ_SESSIONS = 4;
export const EFFECT = 0.1;

const EPSILON = 1e-9;

const DELTA = "ripwire . --quality-delta";
const LOOKUP = "ripwire . --for=<task>";
const FANOUT = 'tools.spectre.ripwire({ action: "pack", task, partition })';

export interface Finding {
  readonly session: string;
  readonly parent?: string;
  readonly count: number;
  readonly missing: string;
}

type MissedVerb = "delta" | "lookup" | "fanout";

const MISSED_VERBS: ReadonlyArray<MissedVerb> = ["delta", "lookup", "fanout"];

const missedBy = (record: UsageRecord): Record<MissedVerb, boolean> => ({
  delta:
    record.edits > 0 &&
    !(record.measured.delta !== undefined && record.measured.delta >= record.edits),
  lookup: record.reads > 0 && record.lookups === 0,
  fanout: record.subagents >= 2 && record.packed === 0,
});

const findingRow = (record: UsageRecord, count: number, missing: string): Finding => ({
  session: record.session,
  ...(record.parent === undefined ? {} : { parent: record.parent }),
  count,
  missing,
});

export const findingsOf = (records: ReadonlyArray<UsageRecord>): ReadonlyArray<Finding> =>
  records.flatMap((record) => {
    const missed = missedBy(record);
    return [
      ...(missed.delta ? [findingRow(record, record.edits, DELTA)] : []),
      ...(missed.lookup ? [findingRow(record, record.reads, LOOKUP)] : []),
      ...(missed.fanout ? [findingRow(record, record.subagents, FANOUT)] : []),
    ];
  });

export interface MissedRates {
  readonly delta: number;
  readonly lookup: number;
  readonly fanout: number;
}

export interface CohortArm {
  readonly sessions: number;
  readonly readSessions: number;
  readonly firstTouchLookup: number;
  readonly firstTouchRate: number;
  readonly missed: MissedRates;
}

export type CohortVerdict = "keep" | "inert" | "insufficient";

export interface CohortComparison {
  readonly cohorts: {
    readonly cues: CohortArm;
    readonly noCues: CohortArm;
    readonly unknown: CohortArm;
  };
  readonly firstTouchDelta: number;
  readonly missedDelta: MissedRates;
  readonly verdict: CohortVerdict;
  readonly summary: string;
}

const rateOf = (count: number, total: number): number => (total === 0 ? 0 : count / total);

const armOf = (records: ReadonlyArray<UsageRecord>): CohortArm => {
  const sessions = records.length;
  const readSessions = records.filter((record) => record.reads > 0).length;
  const firstTouchLookup = records.filter((record) => record.firstTouch === "lookup-first").length;
  return {
    sessions,
    readSessions,
    firstTouchLookup,
    firstTouchRate: rateOf(firstTouchLookup, readSessions),
    missed: {
      delta: rateOf(records.filter((record) => missedBy(record).delta).length, sessions),
      lookup: rateOf(records.filter((record) => missedBy(record).lookup).length, sessions),
      fanout: rateOf(records.filter((record) => missedBy(record).fanout).length, sessions),
    },
  };
};

const ratesDelta = (left: MissedRates, right: MissedRates): MissedRates => ({
  delta: left.delta - right.delta,
  lookup: left.lookup - right.lookup,
  fanout: left.fanout - right.fanout,
});

const pct = (rate: number): string => `${(rate * 100).toFixed(1)}%`;

const pp = (value: number): string => {
  const points = value * 100;
  return `${points > 0 ? "+" : ""}${points.toFixed(1)}pp`;
};

const verdictLine = (
  cohorts: CohortComparison["cohorts"],
  firstTouchDelta: number,
  missedDelta: MissedRates,
): { readonly verdict: CohortVerdict; readonly line: string } => {
  const { cues, noCues } = cohorts;
  const enough =
    cues.sessions >= MIN_SESSIONS &&
    noCues.sessions >= MIN_SESSIONS &&
    cues.readSessions >= MIN_READ_SESSIONS &&
    noCues.readSessions >= MIN_READ_SESSIONS;
  if (!enough) {
    return {
      verdict: "insufficient",
      line: `verdict: insufficient (needs >= ${MIN_SESSIONS} sessions and >= ${MIN_READ_SESSIONS} read sessions per arm)`,
    };
  }
  if (firstTouchDelta >= EFFECT - EPSILON) {
    return {
      verdict: "keep",
      line: `verdict: keep (first-touch delta ${pp(firstTouchDelta)} >= +10pp)`,
    };
  }
  const helped = MISSED_VERBS.find((verb) => -missedDelta[verb] >= EFFECT - EPSILON);
  if (helped !== undefined) {
    return {
      verdict: "keep",
      line: `verdict: keep (missed ${helped} delta ${pp(missedDelta[helped])} <= -10pp)`,
    };
  }
  return { verdict: "inert", line: "verdict: inert — delete the 749-char MOMENTS block" };
};

export const compareCohorts = (records: ReadonlyArray<UsageRecord>): CohortComparison => {
  const cues = armOf(records.filter((record) => record.cue === true));
  const noCues = armOf(records.filter((record) => record.cue === false));
  const unknown = armOf(records.filter((record) => record.cue === undefined));
  const firstTouchDelta = cues.firstTouchRate - noCues.firstTouchRate;
  const missedDelta = ratesDelta(cues.missed, noCues.missed);
  const cohorts = { cues, noCues, unknown };
  const { verdict, line } = verdictLine(cohorts, firstTouchDelta, missedDelta);
  const summary = [
    `cohort comparison: cues ${cues.sessions} sessions (${cues.readSessions} read), no-cues ${noCues.sessions} sessions (${noCues.readSessions} read), unknown ${unknown.sessions}`,
    `  first-touch lookup-first: ${cues.firstTouchLookup}/${cues.readSessions} (${pct(cues.firstTouchRate)}) vs ${noCues.firstTouchLookup}/${noCues.readSessions} (${pct(noCues.firstTouchRate)}), delta ${pp(firstTouchDelta)}`,
    `  missed per session: delta ${pct(cues.missed.delta)} vs ${pct(noCues.missed.delta)}, lookup ${pct(cues.missed.lookup)} vs ${pct(noCues.missed.lookup)}, fanout ${pct(cues.missed.fanout)} vs ${pct(noCues.missed.fanout)}`,
    line,
  ].join("\n");
  return { cohorts, firstTouchDelta, missedDelta, verdict, summary };
};
