import { Option, Schema } from "effect";

export type Reported<A> =
  | { readonly kind: "reported"; readonly value: A }
  | { readonly kind: "missing" };

export interface TestGateTestRow {
  readonly p: string | ReadonlyArray<string>;
  readonly hops: Reported<number>;
  readonly n: Reported<number>;
  readonly runUnknown: Reported<boolean>;
}

export interface TestGateUntestedRow {
  readonly sym: string;
  readonly p: string;
  readonly l: number;
  readonly ccx: number;
}

export interface TestGate {
  readonly changed: Reported<number>;
  readonly impacted: Reported<number>;
  readonly tests: Reported<number>;
  readonly untested: Reported<number>;
  readonly shownTests: Reported<number>;
  readonly testsCapped: Reported<boolean>;
  readonly shownUntested: Reported<number>;
  readonly untestedCapped: Reported<boolean>;
  readonly ccxBar: Reported<number>;
  readonly runFirst: Reported<number>;
  readonly graphAmbiguous: Reported<number>;
  readonly graphUnresolved: Reported<number>;
  readonly graphUnindexed: Reported<number>;
  readonly countsFloor: Reported<boolean>;
  readonly declinedCalls: Reported<number>;
  readonly testsToRun: Reported<ReadonlyArray<TestGateTestRow>>;
  readonly untestedBlastRadius: Reported<ReadonlyArray<TestGateUntestedRow>>;
  readonly at: Reported<string>;
}

export type TestGateParse =
  | { readonly kind: "parsed"; readonly gate: TestGate }
  | { readonly kind: "unparsed" };

const TestGateTestRowJson = Schema.Struct({
  p: Schema.Union([Schema.String, Schema.Array(Schema.String)]),
  hops: Schema.optionalKey(Schema.Number),
  n: Schema.optionalKey(Schema.Number),
  run_unknown: Schema.optionalKey(Schema.Boolean),
});

const TestGateUntestedRowJson = Schema.Struct({
  sym: Schema.String,
  p: Schema.String,
  l: Schema.Number,
  ccx: Schema.Number,
});

const TestGateJson = Schema.Struct({
  changed: Schema.optionalKey(Schema.Number),
  impacted: Schema.optionalKey(Schema.Number),
  tests: Schema.optionalKey(Schema.Number),
  untested: Schema.optionalKey(Schema.Number),
  shown_tests: Schema.optionalKey(Schema.Number),
  tests_capped: Schema.optionalKey(Schema.Boolean),
  shown_untested: Schema.optionalKey(Schema.Number),
  untested_capped: Schema.optionalKey(Schema.Boolean),
  ccx_bar: Schema.optionalKey(Schema.Number),
  run_first: Schema.optionalKey(Schema.Number),
  graph_ambiguous: Schema.optionalKey(Schema.Number),
  graph_unresolved: Schema.optionalKey(Schema.Number),
  graph_unindexed: Schema.optionalKey(Schema.Number),
  counts_floor: Schema.optionalKey(Schema.Boolean),
  declined_calls: Schema.optionalKey(Schema.Number),
  tests_to_run: Schema.optionalKey(Schema.Array(TestGateTestRowJson)),
  untested_blast_radius: Schema.optionalKey(Schema.Array(TestGateUntestedRowJson)),
  at: Schema.optionalKey(Schema.String),
});

const decodeTestGate = Schema.decodeUnknownOption(Schema.fromJsonString(TestGateJson));

const reported = <A>(value: A | undefined): Reported<A> =>
  value === undefined ? { kind: "missing" } : { kind: "reported", value };

const testRowOf = (row: typeof TestGateTestRowJson.Type): TestGateTestRow => ({
  p: row.p,
  hops: reported(row.hops),
  n: reported(row.n),
  runUnknown: reported(row.run_unknown),
});

export const testRowPaths = (row: TestGateTestRow): ReadonlyArray<string> =>
  typeof row.p === "string" ? [row.p] : row.p;

export const parseTestGate = (raw: string): TestGateParse => {
  const decoded = Option.getOrUndefined(decodeTestGate(raw));
  if (decoded === undefined) return { kind: "unparsed" };
  return {
    kind: "parsed",
    gate: {
      changed: reported(decoded.changed),
      impacted: reported(decoded.impacted),
      tests: reported(decoded.tests),
      untested: reported(decoded.untested),
      shownTests: reported(decoded.shown_tests),
      testsCapped: reported(decoded.tests_capped),
      shownUntested: reported(decoded.shown_untested),
      untestedCapped: reported(decoded.untested_capped),
      ccxBar: reported(decoded.ccx_bar),
      runFirst: reported(decoded.run_first),
      graphAmbiguous: reported(decoded.graph_ambiguous),
      graphUnresolved: reported(decoded.graph_unresolved),
      graphUnindexed: reported(decoded.graph_unindexed),
      countsFloor: reported(decoded.counts_floor),
      declinedCalls: reported(decoded.declined_calls),
      testsToRun: reported(decoded.tests_to_run?.map(testRowOf)),
      untestedBlastRadius: reported(
        decoded.untested_blast_radius?.map((row) => ({
          sym: row.sym,
          p: row.p,
          l: row.l,
          ccx: row.ccx,
        })),
      ),
      at: reported(decoded.at),
    },
  };
};

type DeltaVerdict = "block" | "warn" | "pass";

const DeltaJson = Schema.Struct({
  baseline: Schema.optionalKey(Schema.String),
  regressions: Schema.optionalKey(Schema.Number),
  "new-symbol": Schema.optionalKey(Schema.Number),
  new_symbol: Schema.optionalKey(Schema.Number),
  gating: Schema.optionalKey(Schema.Number),
  at: Schema.optionalKey(Schema.String),
  target_ref: Schema.optionalKey(Schema.String),
  verdict: Schema.optionalKey(Schema.Literals(["block", "warn", "pass"])),
  scope: Schema.optionalKey(Schema.String),
  "scoped-out": Schema.optionalKey(Schema.Number),
  "scoped-out-gating": Schema.optionalKey(Schema.Number),
  acked: Schema.optionalKey(Schema.Number),
  stale: Schema.optionalKey(Schema.Number),
  stale_by_kind: Schema.optionalKey(Schema.String),
  stale_next: Schema.optionalKey(Schema.String),
  kinds_skipped: Schema.optionalKey(Schema.String),
  kinds_next: Schema.optionalKey(Schema.String),
  also_skipped: Schema.optionalKey(Schema.String),
  ingest_scope: Schema.optionalKey(Schema.String),
  memory_need: Schema.optionalKey(Schema.String),
  churn: Schema.optionalKey(Schema.String),
  r: Schema.optionalKey(Schema.Array(Schema.JsonObject)),
});

const decodeDeltaJson = Schema.decodeUnknownOption(Schema.fromJsonString(DeltaJson));

const parseDeltaJson = (raw: string, code: number) => {
  const decoded = Option.getOrUndefined(decodeDeltaJson(raw));
  if (decoded === undefined) return undefined;
  const newSymbolRows = (decoded.r ?? [])
    .filter((row) => row.origin === "new-symbol")
    .map((row) => JSON.stringify(row));
  const newSymbols = decoded["new-symbol"] ?? decoded.new_symbol ?? newSymbolRows.length;
  const gating = decoded.gating ?? (code === 2 ? 1 : 0);
  return {
    sha: decoded.at ?? decoded.target_ref ?? "",
    verdict: decoded.verdict,
    gating,
    regressions: decoded.regressions ?? 0,
    newSymbols,
    newSymbolRows,
    baseline: decoded.baseline,
    stale: reported(decoded.stale),
    scope: reported(decoded.scope),
    scopedOut: reported(decoded["scoped-out"]),
    scopedOutGating: reported(decoded["scoped-out-gating"]),
    acked: reported(decoded.acked),
    staleByKind: reported(decoded.stale_by_kind),
    staleNext: reported(decoded.stale_next),
    kindsSkipped: decoded.kinds_skipped,
    kindsNext: decoded.kinds_next,
    alsoSkipped: decoded.also_skipped,
    ingestScope: decoded.ingest_scope,
    memoryNeed: decoded.memory_need,
    churn: decoded.churn,
  };
};

const parseDeltaXml = (xml: string, code: number) => {
  const header = /<quality-delta\b([^>]*)>/.exec(xml)?.[1] ?? "";
  const attr = (name: string): string | undefined =>
    new RegExp(`\\b${name}="([^"]*)"`).exec(header)?.[1];
  const reportedNumber = (name: string): Reported<number> => {
    const raw = attr(name);
    return raw === undefined ? { kind: "missing" } : { kind: "reported", value: Number(raw) };
  };
  const newSymbolRows = [
    ...xml.matchAll(/<r\b[^>]*\borigin="new-symbol"[^>]*?(?:\/>|>[\s\S]*?<\/r>)/g),
  ].map((match) => match[0].trim());
  const gatingRaw = attr("gating");
  const gating = gatingRaw !== undefined ? Number(gatingRaw) : code === 2 ? 1 : 0;
  const regressions = Number(attr("regressions") ?? "0");
  const newSymbolsRaw = attr("new-symbol") ?? attr("new_symbol");
  const newSymbols = newSymbolsRaw !== undefined ? Number(newSymbolsRaw) : newSymbolRows.length;
  const sha = attr("at") ?? attr("target_ref") ?? "";
  const baseline = attr("baseline");
  const stale = reportedNumber("stale");
  const scope = reported(attr("scope"));
  const scopedOut = reportedNumber("scoped-out");
  const scopedOutGating = reportedNumber("scoped-out-gating");
  const acked = reportedNumber("acked");
  const staleByKind = reported(attr("stale_by_kind"));
  const staleNext = reported(attr("stale_next"));
  const kindsSkipped = attr("kinds_skipped");
  const kindsNext = attr("kinds_next");
  const alsoSkipped = attr("also_skipped");
  const ingestScope = attr("ingest_scope");
  const memoryNeed = attr("memory_need");
  const churn = attr("churn");
  const content = xml.replace(/<!--[\s\S]*?-->/g, "");
  const verdictRaw = /<verdict\b[^>]*\bv="([^"]*)"/.exec(content)?.[1];
  const verdict: DeltaVerdict | undefined =
    verdictRaw === "block" || verdictRaw === "warn" || verdictRaw === "pass"
      ? verdictRaw
      : undefined;
  return {
    sha,
    verdict,
    gating,
    regressions,
    newSymbols,
    newSymbolRows,
    baseline,
    stale,
    scope,
    scopedOut,
    scopedOutGating,
    acked,
    staleByKind,
    staleNext,
    kindsSkipped,
    kindsNext,
    alsoSkipped,
    ingestScope,
    memoryNeed,
    churn,
  };
};

export const parseDelta = (raw: string, code: number) => {
  if (raw.trimStart().startsWith("{")) {
    const parsed = parseDeltaJson(raw, code);
    if (parsed !== undefined) return parsed;
  }
  return parseDeltaXml(raw, code);
};

const SCOPE_LIMIT = 64;
const SCOPE_FORBIDDEN = [",", "*", "?", "[", "]", "<", ">", "&", '"', "'"];
const scopeCollator = new Intl.Collator("en", { numeric: true });

const invalidScopePath = (path: string): boolean =>
  path === "diff" || /\s/.test(path) || SCOPE_FORBIDDEN.some((char) => path.includes(char));

export const scopeArgOf = (paths: ReadonlyArray<string>): string | undefined => {
  const unique = [...new Set(paths)].sort(scopeCollator.compare);
  if (unique.length === 0 || unique.length > SCOPE_LIMIT) return undefined;
  if (unique.some(invalidScopePath)) return undefined;
  return unique.join(",");
};

export const BATCH_VERBS = [
  "for",
  "grep",
  "find_symbol",
  "find_referencing_symbols",
  "impact",
  "uses",
  "mentions",
  "analyze",
  "lego",
  "owners",
  "cochange",
  "path_between",
  "exemplar",
  "fetch_body",
  "slice",
  "edit_check",
  "callers",
  "callees",
] as const;

const BATCH_VERB_SET: ReadonlySet<string> = new Set<string>(BATCH_VERBS);
const BATCH_LIMIT = 8;

export interface BatchQuery {
  readonly verb: string;
  readonly arg: string;
}

export type BatchLines =
  | { readonly ok: true; readonly payload: string; readonly count: number }
  | {
      readonly ok: false;
      readonly why: "empty" | "too-many" | "unknown-verb" | "empty-arg" | "newline";
      readonly index?: number;
    };

export const batchLines = (queries: ReadonlyArray<BatchQuery>): BatchLines => {
  if (queries.length === 0) return { ok: false, why: "empty" };
  if (queries.length > BATCH_LIMIT) return { ok: false, why: "too-many" };
  const lines: Array<string> = [];
  for (const [index, query] of queries.entries()) {
    if (!BATCH_VERB_SET.has(query.verb)) return { ok: false, why: "unknown-verb", index };
    if (query.arg === "") return { ok: false, why: "empty-arg", index };
    if (query.arg.includes("\n") || query.arg.includes("\r"))
      return { ok: false, why: "newline", index };
    lines.push(`${query.verb}:${query.arg}`);
  }
  return { ok: true, payload: lines.join("\n"), count: lines.length };
};
