import { describe, expect, test } from "bun:test";
import {
  batchLines,
  parseBatch,
  parseDelta,
  parseTestGate,
  receiptLine,
  scopeArgOf,
  testRowPaths,
} from "../../tools/definitions/search/wire";

const FIXTURES = `${import.meta.dir}/fixtures`;

// ripwire . --test-gate=tools/definitions/search/ripwire.ts --json (exit 4)
const EXIT4_FIXTURE = "test-gate-exit4.json";
// ripwire . --test-gate=README.md --json (exit 0)
const ZERO_FIXTURE = "test-gate-zero.json";
// ripwire . --test-gate=README.md,no/such.ts --json (exit 6)
const PARTIAL_FIXTURE = "test-gate-partial.json";
// ripwire . --quality-delta --scope=tools/definitions/search/* (exit 0)
const DELTA_XML_FIXTURE = "delta-scoped.xml";
// ripwire . --quality-delta --scope=tools/definitions/search/* --json (exit 0)
const DELTA_JSON_FIXTURE = "delta-scoped.json";
const EDIT_CONTRACT_FIXTURE = "edit-check-contract.xml";
const EDIT_UNCHANGED_FIXTURE = "edit-check-unchanged.xml";
const EDIT_NEW_SYMBOL_FIXTURE = "edit-check-new-symbol.xml";
const EDIT_AMBIGUOUS_FIXTURE = "edit-check-ambiguous.xml";

const fixture = (name: string) => Bun.file(`${FIXTURES}/${name}`).text();

const parsedOrThrow = <A extends { readonly kind: string }>(
  parsed: A,
  label: string,
): Extract<A, { readonly kind: "parsed" }> => {
  if (parsed.kind !== "parsed") throw new Error(`expected the ${label} to parse`);
  return parsed as Extract<A, { readonly kind: "parsed" }>;
};

const parsedGate = (raw: string) => parsedOrThrow(parseTestGate(raw), "test gate").gate;

const parsedDelta = (raw: string, code: number) =>
  parsedOrThrow(parseDelta(raw, code), "delta").delta;

const paths64 = Array.from({ length: 64 }, (_, index) => `src/f${index}.ts`);
const paths65 = Array.from({ length: 65 }, (_, index) => `src/f${index}.ts`);

const verbs = [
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
];

describe("parseTestGate", () => {
  test("decodes exit-4 answer with rows, gauges and at", async () => {
    const gate = parsedGate(await fixture(EXIT4_FIXTURE));
    expect(gate.changed).toEqual({ kind: "reported", value: 1 });
    expect(gate.impacted).toEqual({ kind: "reported", value: 22 });
    expect(gate.tests).toEqual({ kind: "reported", value: 10 });
    expect(gate.untested).toEqual({ kind: "reported", value: 2 });
    expect(gate.shownTests).toEqual({ kind: "reported", value: 10 });
    expect(gate.testsCapped).toEqual({ kind: "reported", value: false });
    expect(gate.shownUntested).toEqual({ kind: "reported", value: 2 });
    expect(gate.untestedCapped).toEqual({ kind: "reported", value: false });
    expect(gate.ccxBar).toEqual({ kind: "reported", value: 15 });
    expect(gate.runFirst).toEqual({ kind: "reported", value: 8 });
    expect(gate.graphAmbiguous).toEqual({ kind: "reported", value: 46 });
    expect(gate.graphUnresolved).toEqual({ kind: "reported", value: 1982 });
    expect(gate.graphUnindexed).toEqual({ kind: "reported", value: 32 });
    expect(gate.countsFloor).toEqual({ kind: "reported", value: true });
    expect(gate.declinedCalls).toEqual({ kind: "reported", value: 5 });
    expect(gate.at).toEqual({ kind: "reported", value: "44ef5af94+dirty" });
    expect(gate.testsToRun.kind).toBe("reported");
    if (gate.testsToRun.kind === "reported") expect(gate.testsToRun.value).toHaveLength(3);
    expect(gate.untestedBlastRadius.kind).toBe("reported");
    if (gate.untestedBlastRadius.kind === "reported")
      expect(gate.untestedBlastRadius.value).toHaveLength(2);
  });

  test("keeps reported zero distinct from missing", async () => {
    const gate = parsedGate(await fixture(ZERO_FIXTURE));
    expect(gate.tests).toEqual({ kind: "reported", value: 0 });
    expect(gate.impacted).toEqual({ kind: "reported", value: 0 });
    expect(gate.untested).toEqual({ kind: "reported", value: 0 });
    expect(gate.shownTests).toEqual({ kind: "reported", value: 0 });
    expect(gate.shownUntested).toEqual({ kind: "reported", value: 0 });
    expect(gate.testsCapped).toEqual({ kind: "reported", value: false });
    expect(gate.untestedCapped).toEqual({ kind: "reported", value: false });
    expect(gate.runFirst).toEqual({ kind: "missing" });
    expect(gate.declinedCalls).toEqual({ kind: "missing" });
    expect(gate.testsToRun).toEqual({ kind: "reported", value: [] });
    expect(gate.untestedBlastRadius).toEqual({ kind: "reported", value: [] });
  });

  test("preserves folded p, hops, n and run_unknown", async () => {
    const gate = parsedGate(await fixture(EXIT4_FIXTURE));
    const rows = gate.testsToRun;
    if (rows.kind !== "reported") throw new Error("expected tests_to_run rows");
    expect(rows.value).toEqual([
      {
        p: [
          "test/durable/lifecycle.test.ts",
          "test/durable/remaining.test.ts",
          "test/ripwire-first.test.ts",
          "test/search/land-gate.test.ts",
          "test/search/report.test.ts",
          "test/tools/catalog-routing.test.ts",
          "test/tools/reachable.test.ts",
          "test/tools/schema-boundary.test.ts",
        ],
        hops: { kind: "reported", value: 1 },
        n: { kind: "reported", value: 8 },
        runUnknown: { kind: "reported", value: true },
      },
      {
        p: "test/issues/read.test.ts",
        hops: { kind: "reported", value: 6 },
        n: { kind: "missing" },
        runUnknown: { kind: "reported", value: true },
      },
      {
        p: "test/permissions/tool-gate.test.ts",
        hops: { kind: "reported", value: 8 },
        n: { kind: "missing" },
        runUnknown: { kind: "reported", value: true },
      },
    ]);
    const folded = rows.value[0];
    const unfolded = rows.value[1];
    if (folded === undefined || unfolded === undefined)
      throw new Error("expected three tests_to_run rows");
    expect(testRowPaths(folded)).toEqual([
      "test/durable/lifecycle.test.ts",
      "test/durable/remaining.test.ts",
      "test/ripwire-first.test.ts",
      "test/search/land-gate.test.ts",
      "test/search/report.test.ts",
      "test/tools/catalog-routing.test.ts",
      "test/tools/reachable.test.ts",
      "test/tools/schema-boundary.test.ts",
    ]);
    expect(testRowPaths(unfolded)).toEqual(["test/issues/read.test.ts"]);
  });

  test("decodes untested blast radius rows", async () => {
    const gate = parsedGate(await fixture(EXIT4_FIXTURE));
    expect(gate.untestedBlastRadius).toEqual({
      kind: "reported",
      value: [
        { sym: "register", p: "tools/index.ts", l: 25, ccx: 0 },
        { sym: "update", p: "tools/index.ts", l: 121, ccx: 0 },
      ],
    });
  });

  test("refuses malformed JSON and wrong types", () => {
    expect(parseTestGate("")).toEqual({ kind: "unparsed" });
    expect(parseTestGate("not json")).toEqual({ kind: "unparsed" });
    expect(parseTestGate('{"changed":"one"}')).toEqual({ kind: "unparsed" });
    expect(parseTestGate('{"tests_to_run":"none"}')).toEqual({ kind: "unparsed" });
    expect(parseTestGate('{"tests_to_run":[{"p":"a.ts","hops":"1"}]}')).toEqual({
      kind: "unparsed",
    });
    expect(parseTestGate('{"tests_to_run":[{"p":3}]}')).toEqual({ kind: "unparsed" });
    expect(parseTestGate('{"untested_blast_radius":[{"sym":"x","p":"a.ts","l":1}]}')).toEqual({
      kind: "unparsed",
    });
  });

  test("decodes exit-6 partial", async () => {
    const gate = parsedGate(await fixture(PARTIAL_FIXTURE));
    expect(gate.changed).toEqual({ kind: "reported", value: 1 });
    expect(gate.impacted).toEqual({ kind: "reported", value: 0 });
    expect(gate.tests).toEqual({ kind: "reported", value: 0 });
    expect(gate.untested).toEqual({ kind: "reported", value: 0 });
    expect(gate.ccxBar).toEqual({ kind: "reported", value: 15 });
    expect(gate.graphAmbiguous).toEqual({ kind: "reported", value: 46 });
    expect(gate.graphUnresolved).toEqual({ kind: "reported", value: 2000 });
    expect(gate.graphUnindexed).toEqual({ kind: "reported", value: 32 });
    expect(gate.countsFloor).toEqual({ kind: "reported", value: true });
    expect(gate.at).toEqual({ kind: "reported", value: "44ef5af94+dirty" });
    expect(gate.runFirst).toEqual({ kind: "missing" });
    expect(gate.declinedCalls).toEqual({ kind: "missing" });
    expect(gate.testsToRun).toEqual({ kind: "reported", value: [] });
    expect(gate.untestedBlastRadius).toEqual({ kind: "reported", value: [] });
  });
});

describe("parseDelta", () => {
  test("returns unparsed for empty, malformed JSON and non-XML answers", () => {
    expect(parseDelta("", 0)).toEqual({ kind: "unparsed" });
    expect(parseDelta('{"gating":', 0)).toEqual({ kind: "unparsed" });
    expect(parseDelta("not json", 0)).toEqual({ kind: "unparsed" });
  });

  test("keeps an XML header with missing attributes parsed", () => {
    const parsed = parseDelta('<quality-delta baseline="git-HEAD"></quality-delta>', 0);
    expect(parsed.kind).toBe("parsed");
  });

  test("reads scope/ack attributes from XML", async () => {
    const delta = parsedDelta(await fixture(DELTA_XML_FIXTURE), 0);
    expect(delta.scope).toEqual({ kind: "reported", value: "tools/definitions/search/*" });
    expect(delta.scopedOut).toEqual({ kind: "reported", value: 0 });
    expect(delta.scopedOutGating).toEqual({ kind: "reported", value: 0 });
    expect(delta.acked).toEqual({ kind: "reported", value: 0 });
    expect(delta.stale).toEqual({ kind: "reported", value: 46 });
    expect(delta.staleByKind).toEqual({
      kind: "reported",
      value:
        "api-surface:2,dead-code:1,duplication:24,new-clone-of-reused-helper:13,params:1,short-horizon-churn:5",
    });
    expect(delta.staleNext).toEqual({
      kind: "reported",
      value: "--quality-delta --scope='tools/definitions/search/*' --show-stale",
    });
  });

  test("reads the same from JSON", async () => {
    const delta = parsedDelta(await fixture(DELTA_JSON_FIXTURE), 0);
    expect(delta.scope).toEqual({ kind: "reported", value: "tools/definitions/search/*" });
    expect(delta.scopedOut).toEqual({ kind: "reported", value: 0 });
    expect(delta.scopedOutGating).toEqual({ kind: "reported", value: 0 });
    expect(delta.acked).toEqual({ kind: "reported", value: 0 });
    expect(delta.stale).toEqual({ kind: "reported", value: 46 });
    expect(delta.staleByKind).toEqual({
      kind: "reported",
      value:
        "api-surface:2,dead-code:1,duplication:24,new-clone-of-reused-helper:13,params:1,short-horizon-churn:5",
    });
    expect(delta.staleNext).toEqual({
      kind: "reported",
      value: "--quality-delta --scope='tools/definitions/search/*' --show-stale --json",
    });
  });

  test("missing ack fields stay missing, not zero", () => {
    const xml =
      '<quality-delta schema="ripwire.quality-delta/v1" baseline="git-HEAD" at="abc" gating="0" regressions="0" new-symbol="0"></quality-delta>';
    const fromXml = parsedDelta(xml, 0);
    expect(fromXml.scope).toEqual({ kind: "missing" });
    expect(fromXml.scopedOut).toEqual({ kind: "missing" });
    expect(fromXml.scopedOutGating).toEqual({ kind: "missing" });
    expect(fromXml.acked).toEqual({ kind: "missing" });
    expect(fromXml.stale).toEqual({ kind: "missing" });
    expect(fromXml.staleByKind).toEqual({ kind: "missing" });
    expect(fromXml.staleNext).toEqual({ kind: "missing" });

    const json = JSON.stringify({
      baseline: "git-HEAD",
      at: "abc",
      gating: 0,
      regressions: 0,
      "new-symbol": 0,
    });
    const fromJson = parsedDelta(json, 0);
    expect(fromJson.scope).toEqual({ kind: "missing" });
    expect(fromJson.scopedOut).toEqual({ kind: "missing" });
    expect(fromJson.scopedOutGating).toEqual({ kind: "missing" });
    expect(fromJson.acked).toEqual({ kind: "missing" });
    expect(fromJson.stale).toEqual({ kind: "missing" });
    expect(fromJson.staleByKind).toEqual({ kind: "missing" });
    expect(fromJson.staleNext).toEqual({ kind: "missing" });
  });

  test("keeps today's header fields and new-symbol rows", async () => {
    const xml = parsedDelta(await fixture(DELTA_XML_FIXTURE), 0);
    expect(xml.sha).toBe("44ef5af94+dirty");
    expect(xml.verdict).toBe("pass");
    expect(xml.gating).toBe(0);
    expect(xml.regressions).toBe(0);
    expect(xml.newSymbols).toBe(0);
    expect(xml.newSymbolRows).toEqual([]);
    expect(xml.baseline).toBe("git-HEAD");
    expect(xml.kindsSkipped).toBeUndefined();
    expect(xml.kindsNext).toBeUndefined();
    expect(xml.alsoSkipped).toBeUndefined();
    expect(xml.ingestScope).toBeUndefined();
    expect(xml.memoryNeed).toBeUndefined();
    expect(xml.churn).toBeUndefined();

    const xmlWithRows = parsedDelta(
      '<quality-delta baseline="git-HEAD" at="abc" gating="0" regressions="1" new-symbol="2"><r kind="dead-code" sym="fresh" p="tools/x.ts" l="3" origin="new-symbol" gating="0"/><r origin="new-symbol" kind="duplication"><x/></r><r kind="dead-code" origin="preexisting-worse" p="tools/y.ts"/></quality-delta>',
      0,
    );
    expect(xmlWithRows.sha).toBe("abc");
    expect(xmlWithRows.gating).toBe(0);
    expect(xmlWithRows.regressions).toBe(1);
    expect(xmlWithRows.newSymbols).toBe(2);
    expect(xmlWithRows.newSymbolRows).toEqual([
      '<r kind="dead-code" sym="fresh" p="tools/x.ts" l="3" origin="new-symbol" gating="0"/>',
      '<r origin="new-symbol" kind="duplication"><x/></r>',
    ]);

    const json = parsedDelta(await fixture(DELTA_JSON_FIXTURE), 0);
    expect(json.sha).toBe("44ef5af94+dirty");
    expect(json.verdict).toBeUndefined();
    expect(json.gating).toBe(0);
    expect(json.regressions).toBe(0);
    expect(json.newSymbols).toBe(0);
    expect(json.newSymbolRows).toEqual([]);
    expect(json.baseline).toBe("git-HEAD");

    const jsonWithRows = parsedDelta(
      JSON.stringify({
        at: "abc",
        gating: 0,
        "new-symbol": 1,
        r: [
          { origin: "new-symbol", kind: "dead-code", sym: "fresh", p: "tools/x.ts", l: 3 },
          { origin: "preexisting-worse", kind: "dead-code", sym: "old", p: "tools/y.ts", l: 4 },
        ],
      }),
      0,
    );
    expect(jsonWithRows.newSymbolRows).toHaveLength(1);
  });
});

describe("scopeArgOf", () => {
  test("joins sorted unique paths as CSV", () => {
    expect(
      scopeArgOf([
        "tools/definitions/search/ripwire.ts",
        "tools/definitions/search/wire.ts",
        "tools/definitions/search/ripwire.ts",
      ]),
    ).toBe("tools/definitions/search/ripwire.ts,tools/definitions/search/wire.ts");
    expect(scopeArgOf(["b.ts", "a.ts"])).toBe("a.ts,b.ts");
  });

  test("returns undefined for empty and over 64 paths", () => {
    expect(scopeArgOf([])).toBeUndefined();
    expect(scopeArgOf(paths65)).toBeUndefined();
  });

  test("returns undefined on comma, star, question, bracket, whitespace and XML metacharacters", () => {
    const invalid = [
      "tools/a,b.ts",
      "tools/*.ts",
      "tools/?.ts",
      "tools/[a].ts",
      "tools/a]b.ts",
      "tools/a b.ts",
      "tools/a\tb.ts",
      "tools/a\nb.ts",
      "tools/a<b.ts",
      "tools/a>b.ts",
      "tools/a&b.ts",
      'tools/a"b.ts',
      "tools/a'b.ts",
    ];
    for (const path of invalid) {
      expect(scopeArgOf(["tools/ok.ts", path])).toBeUndefined();
    }
  });

  test("returns undefined for exact diff", () => {
    expect(scopeArgOf(["diff"])).toBeUndefined();
    expect(scopeArgOf(["diff", "tools/ok.ts"])).toBeUndefined();
  });

  test("accepts 64 paths", () => {
    expect(scopeArgOf(paths64)).toBe(paths64.join(","));
  });
});

describe("batchLines", () => {
  test("builds newline-delimited verb:arg payload", () => {
    expect(
      batchLines([
        { verb: "for", arg: "a.ts" },
        { verb: "grep", arg: "needle" },
      ]),
    ).toEqual({ ok: true, payload: "for:a.ts\ngrep:needle", count: 2 });
  });

  test("accepts all 18 verbs", () => {
    expect(verbs).toHaveLength(18);
    const queries = verbs.map((verb, index) => ({ verb, arg: `arg-${index}` }));
    const batches = [queries.slice(0, 8), queries.slice(8, 16), queries.slice(16)];
    for (const batch of batches) {
      const built = batchLines(batch);
      expect(built.ok).toBe(true);
      if (built.ok) {
        expect(built.count).toBe(batch.length);
        expect(built.payload).toBe(batch.map(({ verb, arg }) => `${verb}:${arg}`).join("\n"));
      }
    }
  });

  test("rejects empty, over 8, unknown verb, empty arg, newline, CR", () => {
    expect(batchLines([])).toMatchObject({ ok: false, why: "empty" });
    expect(
      batchLines(Array.from({ length: 9 }, (_, index) => ({ verb: "for", arg: `f${index}.ts` }))),
    ).toMatchObject({ ok: false, why: "too-many" });
    expect(batchLines([{ verb: "nope", arg: "x" }])).toMatchObject({
      ok: false,
      why: "unknown-verb",
    });
    expect(batchLines([{ verb: "for", arg: "" }])).toMatchObject({ ok: false, why: "empty-arg" });
    expect(batchLines([{ verb: "for", arg: "a\nb" }])).toMatchObject({ ok: false, why: "newline" });
    expect(batchLines([{ verb: "for", arg: "a\rb" }])).toMatchObject({ ok: false, why: "newline" });
  });

  test("keeps a colon in the arg", () => {
    expect(batchLines([{ verb: "for", arg: "a:b" }])).toEqual({
      ok: true,
      payload: "for:a:b",
      count: 1,
    });
  });
});

describe("parseBatch", () => {
  test("decodes mixed ok and err rows with XML entities", () => {
    const xml =
      '<batch n="3" requested="3" cap="16"><q i="0" ok="1"><defs n="batchLines"/></q><q i="1" verb="find_symbol" ok="0" err="symbol not found &apos;a&lt;b&gt;c&amp;d&quot;e&quot;&apos;"/><q i="2" ok="1"><grep n="attachSearch"/></q></batch>';
    const parsed = parseBatch(xml);
    expect(parsed).toMatchObject({
      total: 3,
      shown: 3,
      answered: 2,
      hasMore: false,
      overCeiling: false,
      complete: true,
    });
    expect(parsed?.failed).toEqual([
      {
        index: 1,
        verb: "find_symbol",
        ok: false,
        why: "symbol not found 'a<b>c&d\"e\"'",
      },
    ]);
  });

  test("all rows failed still parses with answered zero", () => {
    const xml =
      '<batch n="2" requested="2" cap="16"><q i="0" verb="find_symbol" ok="0" err="symbol not found: zzzz"/><q i="1" verb="grep" ok="0" err="no hits"/></batch>';
    const parsed = parseBatch(xml);
    expect(parsed).toMatchObject({
      total: 2,
      shown: 2,
      answered: 0,
      hasMore: false,
      overCeiling: false,
      complete: true,
    });
    expect(parsed?.failed).toEqual([
      { index: 0, verb: "find_symbol", ok: false, why: "symbol not found: zzzz" },
      { index: 1, verb: "grep", ok: false, why: "no hits" },
    ]);
  });

  test("reads has_more and over_ceiling with the shown count", () => {
    const xml =
      '<batch n="3" requested="3" cap="16" shown="1" has_more="1" over_ceiling="1"><q i="0" ok="1"><defs n="batchLines"/></q></batch>';
    const parsed = parseBatch(xml);
    expect(parsed).toMatchObject({
      total: 3,
      shown: 1,
      answered: 1,
      hasMore: true,
      overCeiling: true,
    });
    expect(parsed?.failed).toEqual([]);
  });

  test("skips q tags inside CDATA", () => {
    const xml =
      '<batch n="1" requested="1" cap="16"><q i="0" ok="1"><grep><![CDATA[<q i="1" ok="0" err="fake"/>]]></grep></q></batch>';
    const parsed = parseBatch(xml);
    expect(parsed).toMatchObject({
      total: 1,
      shown: 1,
      answered: 1,
      failed: [],
      complete: true,
    });
  });

  test("truncated or missing closing tag sets complete false", () => {
    const missingClose = parseBatch(
      '<batch n="2" requested="2" cap="16" shown="2"><q i="0" ok="1"><defs n="a"/></q><q i="1" ok="1"><defs n="b"/></q>',
    );
    expect(missingClose).toBeDefined();
    expect(missingClose?.complete).toBe(false);
    expect(missingClose?.answered).toBe(2);

    const truncated = parseBatch(
      '<batch n="2" requested="2" cap="16" shown="2"><q i="0" ok="1"><defs n="a"/></q><q i="1" ok="0" err="cut off',
    );
    expect(truncated).toBeDefined();
    expect(truncated?.complete).toBe(false);

    const shortRows = parseBatch(
      '<batch n="2" requested="2" cap="16" shown="2"><q i="0" ok="1"><defs n="a"/></q></batch>',
    );
    expect(shortRows).toBeDefined();
    expect(shortRows?.shown).toBe(2);
    expect(shortRows?.complete).toBe(false);
  });

  test("returns undefined when no batch root is present", () => {
    expect(parseBatch("")).toBeUndefined();
    expect(parseBatch("not xml")).toBeUndefined();
    expect(parseBatch('<grep pattern="x"/>')).toBeUndefined();
    expect(parseBatch('<q i="0" ok="1"/>')).toBeUndefined();
  });
});

describe("receiptLine", () => {
  test("formats the probed contract-change answer", async () => {
    expect(receiptLine(await fixture(EDIT_CONTRACT_FIXTURE))).toBe(
      "edit-check: contract-change sym=helper callers=1 incompatible=1 sites=a.ts:3 g=0/0/2 floor=1",
    );
  });

  test("returns undefined for unchanged and new-symbol with no incompatible callers", async () => {
    expect(receiptLine(await fixture(EDIT_UNCHANGED_FIXTURE))).toBeUndefined();
    expect(receiptLine(await fixture(EDIT_NEW_SYMBOL_FIXTURE))).toBeUndefined();
  });

  test("returns undefined on unparsed, empty, ambiguous and missing required attributes", async () => {
    expect(receiptLine("")).toBeUndefined();
    expect(receiptLine("not xml")).toBeUndefined();
    expect(receiptLine(await fixture(EDIT_AMBIGUOUS_FIXTURE))).toBeUndefined();
    expect(
      receiptLine(
        '<edit-check status="contract-change" callers="1" incompatible="1" graph_ambiguous="0" graph_unresolved="0" graph_unindexed="0" counts_floor="1"/>',
      ),
    ).toBeUndefined();
    expect(
      receiptLine(
        '<edit-check status="contract-change" sym="helper" incompatible="1" graph_ambiguous="0" graph_unresolved="0" graph_unindexed="0" counts_floor="1"/>',
      ),
    ).toBeUndefined();
  });

  test("keeps unchanged when incompatible is greater than zero", () => {
    const xml =
      '<edit-check status="unchanged" sym="helper" callers="1" incompatible="1" graph_ambiguous="2" graph_unresolved="3" graph_unindexed="4" counts_floor="0"><c n="caller" p="src/a.ts:7" incompatible="1"/></edit-check>';
    expect(receiptLine(xml)).toBe(
      "edit-check: unchanged sym=helper callers=1 incompatible=1 sites=src/a.ts:7 g=2/3/4 floor=0",
    );
  });

  test("renders counts_floor 0, 1 and missing or non-binary as question mark", () => {
    const withFloor = (floor: string) =>
      `<edit-check status="contract-change" sym="helper" callers="1" incompatible="1" graph_ambiguous="0" graph_unresolved="0" graph_unindexed="0"${floor}><c n="caller" p="src/a.ts:7" incompatible="1"/></edit-check>`;
    expect(receiptLine(withFloor(' counts_floor="1"'))).toContain(" floor=1");
    expect(receiptLine(withFloor(' counts_floor="0"'))).toContain(" floor=0");
    expect(receiptLine(withFloor(""))).toBe(
      "edit-check: contract-change sym=helper callers=1 incompatible=1 sites=src/a.ts:7 g=0/0/0 floor=?",
    );
    expect(receiptLine(withFloor(' counts_floor="maybe"'))).toContain(" floor=?");
  });

  test("keeps at most five unique incompatible sites in row order", () => {
    const xml =
      '<edit-check status="contract-change" sym="x" callers="7" incompatible="7" graph_ambiguous="0" graph_unresolved="0" graph_unindexed="0" counts_floor="1"><c n="a" p="a:1" incompatible="1"/><c n="b" p="b:2" incompatible="1"/><c n="dup" p="a:1" incompatible="1"/><c n="c" p="c:3" incompatible="1"/><c n="d" p="d:4" incompatible="1"/><c n="e" p="e:5" incompatible="1"/><c n="f" p="f:6" incompatible="1"/><c n="ok" p="z:9"/></edit-check>';
    expect(receiptLine(xml)).toBe(
      "edit-check: contract-change sym=x callers=7 incompatible=7 sites=a:1,b:2,c:3,d:4,e:5 g=0/0/0 floor=1",
    );
  });

  test("drops whole sites past the 120-character budget while keeping the count", () => {
    const xml =
      '<edit-check status="contract-change" sym="helper" callers="3" incompatible="3" graph_ambiguous="0" graph_unresolved="0" graph_unindexed="0" counts_floor="1"><c n="a" p="src/a.ts:1" incompatible="1"/><c n="b" p="src/features/very-long-folder/b.ts:20" incompatible="1"/><c n="c" p="src/features/very-long-folder/c.ts:21" incompatible="1"/></edit-check>';
    const line = receiptLine(xml);
    expect(line).toBe(
      "edit-check: contract-change sym=helper callers=3 incompatible=3 sites=src/a.ts:1 g=0/0/0 floor=1",
    );
    expect((line ?? "").length).toBeLessThanOrEqual(120);
  });

  test("decodes XML entities in sym and site values", () => {
    const xml =
      '<edit-check status="contract-change" sym="a&lt;b&gt;&amp;c&quot;d" callers="1" incompatible="1" graph_ambiguous="0" graph_unresolved="0" graph_unindexed="0" counts_floor="1"><c n="caller" p="src/&lt;x&gt;&amp;y.ts:2" incompatible="1"/></edit-check>';
    expect(receiptLine(xml)).toBe(
      'edit-check: contract-change sym=a<b>&c"d callers=1 incompatible=1 sites=src/<x>&y.ts:2 g=0/0/0 floor=1',
    );
  });

  test("skips newline-bearing site values and rejects a newline-bearing sym", () => {
    const badSym =
      '<edit-check status="contract-change" sym="bad&#10;sym" callers="1" incompatible="1" graph_ambiguous="0" graph_unresolved="0" graph_unindexed="0" counts_floor="1"><c n="caller" p="src/a.ts:2" incompatible="1"/></edit-check>';
    expect(receiptLine(badSym)).toBeUndefined();
    const badSymCr =
      '<edit-check status="contract-change" sym="bad&#13;sym" callers="1" incompatible="1" graph_ambiguous="0" graph_unresolved="0" graph_unindexed="0" counts_floor="1"><c n="caller" p="src/a.ts:2" incompatible="1"/></edit-check>';
    expect(receiptLine(badSymCr)).toBeUndefined();
    const badSite =
      '<edit-check status="contract-change" sym="helper" callers="3" incompatible="3" graph_ambiguous="0" graph_unresolved="0" graph_unindexed="0" counts_floor="1"><c n="lf" p="bad&#10;site.ts:1" incompatible="1"/><c n="cr" p="bad&#13;site.ts:2" incompatible="1"/><c n="ok" p="src/ok.ts:3" incompatible="1"/></edit-check>';
    expect(receiptLine(badSite)).toBe(
      "edit-check: contract-change sym=helper callers=3 incompatible=3 sites=src/ok.ts:3 g=0/0/0 floor=1",
    );
  });
});
