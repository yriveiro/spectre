import { Option, Schema } from "effect";

export type Reported<A> =
  | { readonly kind: "reported"; readonly value: A }
  | { readonly kind: "missing" };

export interface Pack {
  readonly partitions: number;
  readonly requested: number;
  readonly overlapMax?: string;
  readonly overlapMean?: string;
  readonly sharedSymbols?: number;
  readonly unionSymbols?: number;
  readonly coreSymbols?: number;
  readonly modules?: number;
  readonly totalBytes?: number;
}

export type PackParse =
  | { readonly kind: "parsed"; readonly pack: Pack }
  | { readonly kind: "unparsed" };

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

export interface Delta {
  readonly sha: string;
  readonly verdict?: DeltaVerdict;
  readonly gating: number;
  readonly regressions: number;
  readonly newSymbols: number;
  readonly newSymbolRows: ReadonlyArray<string>;
  readonly baseline?: string;
  readonly stale: Reported<number>;
  readonly scope: Reported<string>;
  readonly scopedOut: Reported<number>;
  readonly scopedOutGating: Reported<number>;
  readonly acked: Reported<number>;
  readonly staleByKind: Reported<string>;
  readonly staleNext: Reported<string>;
  readonly kindsSkipped?: string;
  readonly kindsNext?: string;
  readonly alsoSkipped?: string;
  readonly ingestScope?: string;
  readonly memoryNeed?: string;
  readonly churn?: string;
}

export type DeltaParse =
  | { readonly kind: "parsed"; readonly delta: Delta }
  | { readonly kind: "unparsed" };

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

const parseDeltaJson = (raw: string, code: number): Delta | undefined => {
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

const parseDeltaXml = (xml: string, code: number): Delta => {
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

export const parseDelta = (raw: string, code: number): DeltaParse => {
  if (raw.trim() === "") return { kind: "unparsed" };
  if (raw.trimStart().startsWith("{")) {
    const parsed = parseDeltaJson(raw, code);
    if (parsed !== undefined) return { kind: "parsed", delta: parsed };
  }
  if (/<quality-delta\b[^>]*>/.test(raw)) {
    return { kind: "parsed", delta: parseDeltaXml(raw, code) };
  }
  return { kind: "unparsed" };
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

export interface BatchFailedQuery {
  readonly index: number;
  readonly verb: string;
  readonly ok: false;
  readonly why?: string;
}

export interface BatchOutcome {
  readonly total: number;
  readonly shown: number;
  readonly answered: number;
  readonly failed: ReadonlyArray<BatchFailedQuery>;
  readonly hasMore: boolean;
  readonly overCeiling: boolean;
  readonly complete: boolean;
}

const XML_ENTITIES: Readonly<Record<string, string>> = {
  apos: "'",
  quot: '"',
  lt: "<",
  gt: ">",
  amp: "&",
};

const decodeXml = (raw: string): string =>
  raw.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (whole, name: string) => {
    if (name.startsWith("#x") || name.startsWith("#X")) {
      const code = Number.parseInt(name.slice(2), 16);
      return code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    }
    if (name.startsWith("#")) {
      const code = Number.parseInt(name.slice(1), 10);
      return code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    }
    return XML_ENTITIES[name] ?? whole;
  });

const parseAttrs = (tag: string): ReadonlyMap<string, string> => {
  const attrs = new Map<string, string>();
  for (const match of tag.matchAll(/([A-Za-z_][\w:-]*)\s*=\s*"([^"]*)"/g)) {
    const name = match[1];
    const value = match[2];
    if (name !== undefined && value !== undefined) attrs.set(name, value);
  }
  return attrs;
};

const tagEnd = (source: string, from: number): number => {
  let quote: '"' | "'" | undefined;
  for (let index = from; index < source.length; index += 1) {
    const char = source[index];
    if (quote !== undefined) {
      if (char === quote) quote = undefined;
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      continue;
    }
    if (char === ">") return index;
  }
  return -1;
};

const scanTagRows = (source: string, tag: string): ReadonlyArray<ReadonlyMap<string, string>> => {
  const rows: Array<ReadonlyMap<string, string>> = [];
  let index = 0;
  while (index < source.length) {
    if (source.startsWith("<![CDATA[", index)) {
      const end = source.indexOf("]]>", index + 9);
      if (end === -1) break;
      index = end + 3;
      continue;
    }
    if (source.startsWith("<!--", index)) {
      const end = source.indexOf("-->", index + 4);
      if (end === -1) break;
      index = end + 3;
      continue;
    }
    const isRow =
      source.startsWith(`<${tag}`, index) && /[\s/>]/.test(source[index + tag.length + 1] ?? "");
    if (!isRow) {
      index += 1;
      continue;
    }
    const end = tagEnd(source, index + tag.length);
    if (end === -1) break;
    rows.push(parseAttrs(source.slice(index + tag.length, end)));
    index = end + 1;
  }
  return rows;
};

const scanQRows = (source: string): ReadonlyArray<ReadonlyMap<string, string>> =>
  scanTagRows(source, "q");

export const parseBatch = (raw: string): BatchOutcome | undefined => {
  const open = /<batch\b([^>]*)>/.exec(raw);
  if (open === null) return undefined;
  const header = parseAttrs(open[1] ?? "");
  const source = raw.slice((open.index ?? 0) + open[0].length);
  const rows = scanQRows(source);
  const attrNumber = (name: string): number | undefined => {
    const value = header.get(name);
    if (value === undefined) return undefined;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  };
  const total = attrNumber("n") ?? rows.length;
  const shown = attrNumber("shown") ?? total;
  const answered = rows.filter((row) => row.get("ok") === "1").length;
  const failed: Array<BatchFailedQuery> = [];
  for (const [position, row] of rows.entries()) {
    if (row.get("ok") === "1") continue;
    const indexRaw = row.get("i");
    const index = indexRaw !== undefined && /^\d+$/.test(indexRaw) ? Number(indexRaw) : position;
    const err = row.get("err");
    failed.push({
      index,
      verb: row.get("verb") ?? "",
      ok: false,
      ...(err === undefined ? {} : { why: decodeXml(err) }),
    });
  }
  const closed = source.includes("</batch>");
  return {
    total,
    shown,
    answered,
    failed,
    hasMore: header.get("has_more") === "1",
    overCeiling: header.get("over_ceiling") === "1",
    complete: closed && rows.length === shown,
  };
};

export const parsePack = (raw: string): PackParse => {
  const open = /<ctx-partitions\b([^>]*)>/.exec(raw);
  if (open === null || !raw.includes("</ctx-partitions>")) return { kind: "unparsed" };
  const attrs = parseAttrs(open[1] ?? "");
  const numberAttr = (name: string): number | undefined => {
    const value = attrs.get(name);
    if (value === undefined) return undefined;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  };
  const partitions = numberAttr("partitions");
  const requested = numberAttr("requested");
  if (partitions === undefined || requested === undefined) return { kind: "unparsed" };
  const overlapMax = attrs.get("overlap_max");
  const overlapMean = attrs.get("overlap_mean");
  const sharedSymbols = numberAttr("shared_symbols");
  const unionSymbols = numberAttr("union_symbols");
  const coreSymbols = numberAttr("core_symbols");
  const modules = numberAttr("modules");
  const totalBytes = numberAttr("total_bytes");
  return {
    kind: "parsed",
    pack: {
      partitions,
      requested,
      ...(overlapMax === undefined ? {} : { overlapMax }),
      ...(overlapMean === undefined ? {} : { overlapMean }),
      ...(sharedSymbols === undefined ? {} : { sharedSymbols }),
      ...(unionSymbols === undefined ? {} : { unionSymbols }),
      ...(coreSymbols === undefined ? {} : { coreSymbols }),
      ...(modules === undefined ? {} : { modules }),
      ...(totalBytes === undefined ? {} : { totalBytes }),
    },
  };
};

const RECEIPT_MAX_SITES = 5;
const RECEIPT_MAX_LENGTH = 120;

const stripComments = (xml: string): string => xml.replace(/<!--[\s\S]*?-->/g, "");

const hasNewline = (value: string): boolean => value.includes("\n") || value.includes("\r");

const countAttr = (raw: string | undefined): number | undefined => {
  if (raw === undefined || !/^\d+$/.test(raw)) return undefined;
  const value = Number(raw);
  return Number.isSafeInteger(value) ? value : undefined;
};

export const receiptLine = (xml: string): string | undefined => {
  const content = stripComments(xml);
  const open = /<edit-check\b([^>]*)>/.exec(content);
  if (open === null) return undefined;
  const attrs = parseAttrs(open[1] ?? "");
  const statusRaw = attrs.get("status");
  const symRaw = attrs.get("sym");
  const callers = countAttr(attrs.get("callers"));
  const incompatible = countAttr(attrs.get("incompatible"));
  const ambiguous = countAttr(attrs.get("graph_ambiguous"));
  const unresolved = countAttr(attrs.get("graph_unresolved"));
  const unindexed = countAttr(attrs.get("graph_unindexed"));
  if (
    statusRaw === undefined ||
    symRaw === undefined ||
    callers === undefined ||
    incompatible === undefined ||
    ambiguous === undefined ||
    unresolved === undefined ||
    unindexed === undefined
  ) {
    return undefined;
  }
  const status = decodeXml(statusRaw);
  const sym = decodeXml(symRaw);
  if (status === "" || sym === "" || hasNewline(sym)) return undefined;
  if ((status === "unchanged" || status === "new-symbol") && incompatible === 0) return undefined;
  const floorRaw = attrs.get("counts_floor");
  const floor = floorRaw === "0" ? "0" : floorRaw === "1" ? "1" : "?";
  const sites: Array<string> = [];
  const seen = new Set<string>();
  for (const row of scanTagRows(content.slice(open.index), "c")) {
    if (row.get("incompatible") !== "1") continue;
    if (sites.length >= RECEIPT_MAX_SITES) break;
    const raw = row.get("p");
    if (raw === undefined) continue;
    const p = decodeXml(raw);
    if (p === "" || hasNewline(p) || seen.has(p)) continue;
    seen.add(p);
    sites.push(p);
  }
  const head = `edit-check: ${status} sym=${sym} callers=${callers} incompatible=${incompatible}`;
  const tail = ` g=${ambiguous}/${unresolved}/${unindexed} floor=${floor}`;
  const chosen: Array<string> = [];
  for (const site of sites) {
    const candidate = `${head} sites=${[...chosen, site].join(",")}${tail}`;
    if (candidate.length > RECEIPT_MAX_LENGTH) break;
    chosen.push(site);
  }
  return chosen.length === 0 ? `${head}${tail}` : `${head} sites=${chosen.join(",")}${tail}`;
};

export interface AtTarget {
  readonly p: string;
  readonly sym: string;
}

export const parseAt = (xml: string): AtTarget | undefined => {
  const content = stripComments(xml);
  const open = /<at\b([^>]*)>/.exec(content);
  if (open === null) return undefined;
  const attrs = parseAttrs(open[1] ?? "");
  const pRaw = attrs.get("p");
  const symRaw = attrs.get("sym");
  if (pRaw === undefined || symRaw === undefined) return undefined;
  const p = decodeXml(pRaw);
  const sym = decodeXml(symRaw);
  if (p === "" || sym === "" || hasNewline(p) || hasNewline(sym)) return undefined;
  return { p, sym };
};
