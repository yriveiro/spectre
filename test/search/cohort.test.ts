import { describe, expect, test } from "bun:test";
import {
  compareCohorts,
  EFFECT,
  findingsOf,
  MIN_READ_SESSIONS,
  MIN_SESSIONS,
} from "../../tools/definitions/search/cohort";
import type { UsageRecord } from "../../tools/definitions/search/measure";

const PROJECT = "prj_cohort_test";

const DELTA = "ripwire . --quality-delta";
const LOOKUP = "ripwire . --for=<task>";
const FANOUT = 'tools.spectre.ripwire({ action: "pack", task, partition })';

const record = (session: string, overrides: Partial<UsageRecord> = {}): UsageRecord => ({
  session,
  project: PROJECT,
  lookups: 0,
  reads: 0,
  edits: 0,
  subagents: 0,
  packed: 0,
  measured: {},
  ...overrides,
});

interface SessionSpec {
  readonly firstTouch?: "lookup-first" | "read-first";
  readonly missed?: ReadonlyArray<"delta" | "lookup" | "fanout">;
  readonly reads?: number;
}

const arm = (
  prefix: string,
  count: number,
  cue: boolean | undefined,
  specs: ReadonlyArray<SessionSpec> = [],
): Array<UsageRecord> =>
  Array.from({ length: count }, (_, index) => {
    const spec = specs[index] ?? {};
    const missed = new Set(spec.missed ?? []);
    const reads = spec.reads ?? (spec.firstTouch === undefined ? 0 : 1);
    return record(`${prefix}_${index}`, {
      ...(cue === undefined ? {} : { cue }),
      ...(spec.firstTouch === undefined ? {} : { firstTouch: spec.firstTouch }),
      reads,
      lookups: reads === 0 ? 0 : missed.has("lookup") ? 0 : 1,
      edits: missed.has("delta") ? 1 : 0,
      subagents: missed.has("fanout") ? 2 : 0,
    });
  });

describe("findingsOf", () => {
  test("names edits without a fresh delta, reads without a lookup, and two worker spawns without a pack", () => {
    expect(
      findingsOf([
        record("ses_edits", { edits: 3 }),
        record("ses_fresh", { edits: 2, measured: { delta: 2 } }),
        record("ses_stale", { edits: 2, measured: { delta: 1 } }),
        record("ses_reads", { reads: 2 }),
        record("ses_looked", { reads: 2, lookups: 1 }),
        record("ses_fanout", { subagents: 2 }),
        record("ses_packed", { subagents: 2, packed: 1 }),
        record("ses_single", { subagents: 1 }),
      ]),
    ).toEqual([
      { session: "ses_edits", count: 3, missing: DELTA },
      { session: "ses_stale", count: 2, missing: DELTA },
      { session: "ses_reads", count: 2, missing: LOOKUP },
      { session: "ses_fanout", count: 2, missing: FANOUT },
    ]);
  });

  test("a legacy record with two counted subagents still names worker fanout", () => {
    expect(findingsOf([record("ses_legacy_fanout", { subagents: 2 })])).toEqual([
      { session: "ses_legacy_fanout", count: 2, missing: FANOUT },
    ]);
  });

  test("a clean record names nothing and a child names its parent", () => {
    expect(findingsOf([record("ses_clean")])).toEqual([]);
    expect(findingsOf([record("ses_child", { parent: "ses_parent", reads: 1 })])).toEqual([
      { session: "ses_child", parent: "ses_parent", count: 1, missing: LOOKUP },
    ]);
  });
});

describe("compareCohorts", () => {
  test("assigns cue true to cues, cue false to no-cues, and absent cue to unknown", () => {
    const comparison = compareCohorts([
      ...arm("cues", 2, true, [{ firstTouch: "lookup-first" }]),
      ...arm("no", 3, false, [{ firstTouch: "read-first" }]),
      ...arm("unknown", 4, undefined),
    ]);
    expect(comparison.cohorts.cues.sessions).toBe(2);
    expect(comparison.cohorts.noCues.sessions).toBe(3);
    expect(comparison.cohorts.unknown.sessions).toBe(4);
    expect(comparison.verdict).toBe("insufficient");
  });

  test("computes first-touch rate and missed-verb rates per arm", () => {
    const comparison = compareCohorts([
      ...arm("cues", 9, true, [
        { firstTouch: "lookup-first" },
        { firstTouch: "lookup-first" },
        { firstTouch: "lookup-first" },
        { firstTouch: "lookup-first" },
        { firstTouch: "lookup-first" },
        { firstTouch: "lookup-first" },
        { firstTouch: "read-first" },
        { firstTouch: "read-first" },
        { firstTouch: "read-first" },
      ]),
      ...arm("no", 9, false, [
        { firstTouch: "lookup-first" },
        { firstTouch: "lookup-first" },
        { firstTouch: "lookup-first" },
        { firstTouch: "lookup-first" },
        { firstTouch: "read-first", missed: ["delta"] },
        { firstTouch: "read-first" },
        { firstTouch: "read-first" },
        { firstTouch: "read-first", missed: ["fanout"] },
        { firstTouch: "read-first", missed: ["fanout"] },
      ]),
    ]);
    expect(comparison.cohorts.cues.readSessions).toBe(9);
    expect(comparison.cohorts.cues.firstTouchLookup).toBe(6);
    expect(comparison.cohorts.cues.firstTouchRate).toBeCloseTo(6 / 9, 5);
    expect(comparison.cohorts.cues.missed).toEqual({ delta: 0, lookup: 0, fanout: 0 });
    expect(comparison.cohorts.noCues.readSessions).toBe(9);
    expect(comparison.cohorts.noCues.firstTouchLookup).toBe(4);
    expect(comparison.cohorts.noCues.firstTouchRate).toBeCloseTo(4 / 9, 5);
    expect(comparison.cohorts.noCues.missed.delta).toBeCloseTo(1 / 9, 5);
    expect(comparison.cohorts.noCues.missed.lookup).toBeCloseTo(0, 5);
    expect(comparison.cohorts.noCues.missed.fanout).toBeCloseTo(2 / 9, 5);
    expect(comparison.firstTouchDelta).toBeCloseTo(6 / 9 - 4 / 9, 5);
    expect(EFFECT).toBe(0.1);
  });

  test("is insufficient when either arm misses the session minimum or the read minimum", () => {
    expect(MIN_SESSIONS).toBe(8);
    expect(MIN_READ_SESSIONS).toBe(4);
    const fewSessions = compareCohorts([
      ...arm(
        "cues",
        7,
        true,
        Array.from({ length: 7 }, () => ({ firstTouch: "lookup-first" })),
      ),
      ...arm(
        "no",
        8,
        false,
        Array.from({ length: 8 }, () => ({ firstTouch: "read-first" })),
      ),
    ]);
    expect(fewSessions.verdict).toBe("insufficient");

    const fewReads = compareCohorts([
      ...arm("cues", 8, true, [
        { firstTouch: "lookup-first" },
        { firstTouch: "lookup-first" },
        { firstTouch: "lookup-first" },
      ]),
      ...arm(
        "no",
        8,
        false,
        Array.from({ length: 4 }, () => ({ firstTouch: "read-first" })),
      ),
    ]);
    expect(fewReads.cohorts.cues.readSessions).toBe(3);
    expect(fewReads.verdict).toBe("insufficient");
  });

  test("keeps at a first-touch improvement of at least 10pp and is inert below it", () => {
    const keep = compareCohorts([
      ...arm("cues", 10, true, [
        ...Array.from({ length: 6 }, () => ({ firstTouch: "lookup-first" as const })),
        ...Array.from({ length: 4 }, () => ({ firstTouch: "read-first" as const })),
      ]),
      ...arm("no", 10, false, [
        ...Array.from({ length: 5 }, () => ({ firstTouch: "lookup-first" as const })),
        ...Array.from({ length: 5 }, () => ({ firstTouch: "read-first" as const })),
      ]),
    ]);
    expect(keep.firstTouchDelta).toBeCloseTo(0.1, 5);
    expect(keep.verdict).toBe("keep");

    const inert = compareCohorts([
      ...arm("cues", 10, true, [
        ...Array.from({ length: 5 }, () => ({ firstTouch: "lookup-first" as const })),
        ...Array.from({ length: 5 }, () => ({ firstTouch: "read-first" as const })),
      ]),
      ...arm("no", 10, false, [
        ...Array.from({ length: 5 }, () => ({ firstTouch: "lookup-first" as const })),
        ...Array.from({ length: 5 }, () => ({ firstTouch: "read-first" as const })),
      ]),
    ]);
    expect(inert.verdict).toBe("inert");
  });

  test("keeps when any missed-verb rate falls by at least 10pp without a first-touch gain", () => {
    for (const missed of ["delta", "lookup", "fanout"] as const) {
      const comparison = compareCohorts([
        ...arm(
          "cues",
          8,
          true,
          Array.from({ length: 4 }, () => ({ firstTouch: "lookup-first" })),
        ),
        ...arm(
          "no",
          8,
          false,
          Array.from({ length: 4 }, (_, index) => ({
            firstTouch: "lookup-first" as const,
            ...(index === 0 ? { missed: [missed] } : {}),
          })),
        ),
      ]);
      expect(comparison.firstTouchDelta).toBeCloseTo(0, 5);
      expect(comparison.cohorts.noCues.missed[missed]).toBeCloseTo(1 / 8, 5);
      expect(comparison.verdict).toBe("keep");
    }
  });

  test("excludes unknown rows from both arms and the verdict", () => {
    const comparison = compareCohorts([
      ...arm(
        "cues",
        8,
        true,
        Array.from({ length: 4 }, () => ({ firstTouch: "lookup-first" })),
      ),
      ...arm(
        "no",
        8,
        false,
        Array.from({ length: 4 }, () => ({ firstTouch: "lookup-first" })),
      ),
      ...arm(
        "unknown",
        6,
        undefined,
        Array.from({ length: 6 }, () => ({
          firstTouch: "lookup-first" as const,
          missed: ["delta", "lookup", "fanout"] as const,
        })),
      ),
    ]);
    expect(comparison.cohorts.unknown.sessions).toBe(6);
    expect(comparison.cohorts.cues.sessions).toBe(8);
    expect(comparison.cohorts.noCues.sessions).toBe(8);
    expect(comparison.cohorts.cues.missed).toEqual({ delta: 0, lookup: 0, fanout: 0 });
    expect(comparison.cohorts.noCues.missed).toEqual({ delta: 0, lookup: 0, fanout: 0 });
    expect(comparison.verdict).toBe("inert");
  });

  test("prints the comparison and keep, inert and insufficient verdict lines", () => {
    const keep = compareCohorts([
      ...arm("cues", 9, true, [
        { firstTouch: "lookup-first" },
        { firstTouch: "lookup-first" },
        { firstTouch: "lookup-first" },
        { firstTouch: "lookup-first" },
        { firstTouch: "lookup-first" },
        { firstTouch: "lookup-first" },
        { firstTouch: "read-first" },
      ]),
      ...arm("no", 9, false, [
        { firstTouch: "lookup-first" },
        { firstTouch: "lookup-first" },
        { firstTouch: "lookup-first" },
        { firstTouch: "lookup-first" },
        { firstTouch: "read-first", missed: ["delta"] },
        { firstTouch: "read-first" },
        { firstTouch: "read-first" },
      ]),
    ]);
    const keepLines = keep.summary.split("\n");
    expect(keepLines[0]).toBe(
      "cohort comparison: cues 9 sessions (7 read), no-cues 9 sessions (7 read), unknown 0",
    );
    expect(keepLines[1]).toBe(
      "  first-touch lookup-first: 6/7 (85.7%) vs 4/7 (57.1%), delta +28.6pp",
    );
    expect(keep.summary).toContain("  missed per session: delta 0.0% vs 11.1%");
    expect(keep.summary).toContain("verdict: keep (first-touch delta +28.6pp >= +10pp)");

    const inert = compareCohorts([
      ...arm(
        "cues",
        8,
        true,
        Array.from({ length: 4 }, () => ({ firstTouch: "lookup-first" })),
      ),
      ...arm(
        "no",
        8,
        false,
        Array.from({ length: 4 }, () => ({ firstTouch: "lookup-first" })),
      ),
    ]);
    expect(inert.summary).toContain("verdict: inert — delete the 749-char MOMENTS block");

    const insufficient = compareCohorts(arm("cues", 2, true));
    expect(insufficient.summary).toContain("verdict: insufficient");
    expect(insufficient.summary).not.toContain("delete the 749-char MOMENTS block");
  });
});
