import { describe, expect, test } from "bun:test";
import { Schema } from "effect";
import {
  artifactId,
  Content,
  commandFromInput,
  DiffInput,
  evidenceToken,
  Input,
  lineNumber,
  mermaid,
  nonEmpty,
  normalizeContent,
  Output,
  PatchInput,
  PatchPlan,
  prNumber,
  ReportContent,
  ref,
  refused,
  relativePath,
  StoredContent,
  sectionKey,
  title,
} from "../../tools/definitions/canvas/contract";
import { diagnostic, problem } from "../../tools/definitions/canvas/problem";

const decode = (schema: unknown, payload: unknown) =>
  Schema.decodeUnknownOption(schema as never)(payload)._tag;

describe("branded smart constructors", () => {
  test("a blank title, body, or Mermaid source is refused", () => {
    expect(title("  ")._tag).toBe("Failure");
    expect(title("Ledger")._tag).toBe("Success");
    expect(mermaid("")._tag).toBe("Failure");
    expect(mermaid("flowchart LR\n A-->B")._tag).toBe("Success");
  });

  test("artifact ids, evidence tokens, refs, numbers, paths, and keys keep their allowlist", () => {
    expect(artifactId("art_abc_123")._tag).toBe("Success");
    expect(artifactId("x")._tag).toBe("Failure");
    expect(evidenceToken("pr-7-abcdef0-123456")._tag).toBe("Success");
    expect(evidenceToken("../escape")._tag).toBe("Failure");
    expect(ref("main")._tag).toBe("Success");
    expect(ref("feature/retry-2")._tag).toBe("Success");
    expect(ref("-flag")._tag).toBe("Failure");
    expect(ref("a..b")._tag).toBe("Success");
    expect(ref("..")._tag).toBe("Failure");
    expect(ref("a/../b")._tag).toBe("Failure");
    expect(ref("HEAD~1")._tag).toBe("Failure");
    expect(prNumber(7)._tag).toBe("Success");
    expect(prNumber(0)._tag).toBe("Failure");
    expect(prNumber(1.5)._tag).toBe("Failure");
    expect(lineNumber(1)._tag).toBe("Success");
    expect(lineNumber(0)._tag).toBe("Failure");
    const cleaned = relativePath("./src/a.ts");
    expect(cleaned._tag).toBe("Success");
    if (cleaned._tag === "Success") expect(String(cleaned.success)).toBe("src/a.ts");
    expect(relativePath("src/a.ts")._tag).toBe("Success");
    expect(relativePath("/abs/a.ts")._tag).toBe("Failure");
    expect(relativePath("../outside.ts")._tag).toBe("Failure");
    expect(sectionKey("metrics-1")._tag).toBe("Success");
    expect(sectionKey("Bad Key")._tag).toBe("Failure");
    expect(nonEmpty([], "empty")._tag).toBe("Failure");
    expect(nonEmpty([1], "empty")._tag).toBe("Success");
  });
});

describe("wire targets and kind-indexed patch plans", () => {
  test("diff requires one explicit target union arm", () => {
    expect(decode(DiffInput, { action: "diff", target: { kind: "pull-request", number: 7 } })).toBe(
      "Some",
    );
    expect(
      decode(DiffInput, {
        action: "diff",
        target: { kind: "url", url: "https://github.com/o/r/pull/7" },
      }),
    ).toBe("Some");
    expect(
      decode(DiffInput, {
        action: "diff",
        target: { kind: "local", base: "main", head: "feature" },
      }),
    ).toBe("Some");
    expect(decode(DiffInput, { action: "diff", target: { kind: "local", base: "main" } })).toBe(
      "None",
    );
    expect(decode(DiffInput, { action: "diff", pr: 7 })).toBe("None");
    expect(decode(DiffInput, { action: "diff", target: { kind: "elsewhere" } })).toBe("None");
  });

  test("a patch plan is tagged by stored document kind and rejects impossible ops", () => {
    expect(
      decode(PatchPlan, {
        kind: "report",
        ops: [
          { op: "set-title", title: "New" },
          { op: "replace-section", heading: "Summary", markdown: "New text" },
          { op: "append-markdown", markdown: "More" },
        ],
      }),
    ).toBe("Some");
    expect(
      decode(PatchPlan, { kind: "report", ops: [{ op: "set-diagram", mermaid: "flowchart LR" }] }),
    ).toBe("None");
    expect(
      decode(PatchPlan, { kind: "board", ops: [{ op: "set-diagram", mermaid: "flowchart LR" }] }),
    ).toBe("None");
    expect(
      decode(PatchPlan, {
        kind: "diagram",
        ops: [{ op: "set-diagram", mermaid: "flowchart LR", takeaway: "x" }],
      }),
    ).toBe("Some");
    expect(decode(PatchPlan, { kind: "page", ops: [{ op: "set-summary", summary: "s" }] })).toBe(
      "None",
    );
    expect(
      decode(PatchInput, {
        action: "patch",
        id: "art_1",
        patch: { kind: "pr", ops: [{ op: "remove-point", index: 1 }] },
      }),
    ).toBe("Some");
    expect(decode(PatchInput, { action: "patch", id: "art_1" })).toBe("None");
  });
});

describe("stored documents, recipes, and normalization", () => {
  test("stored content never carries a recipe", () => {
    expect(decode(StoredContent, { kind: "brain" })).toBe("None");
    expect(decode(StoredContent, { kind: "nocturna" })).toBe("None");
    expect(decode(Content, { kind: "brain" })).toBe("Some");
    expect(decode(Content, { kind: "report", title: "t", markdown: "m" })).toBe("Some");
  });

  test("empty titles and bodies keep their kind-specific sentences", () => {
    const report = normalizeContent({ kind: "report", title: " ", markdown: "x" });
    expect(report._tag).toBe("Failure");
    if (report._tag === "Success") throw new Error("expected refusal");
    expect(report.failure.diagnostics[0]?.message).toBe("the report title must not be empty");
    expect(report.failure.diagnostics[0]?.code).toBe("canvas/empty");

    const body = normalizeContent({ kind: "report", title: "T", markdown: "  " });
    expect(body._tag).toBe("Failure");
    if (body._tag === "Success") throw new Error("expected refusal");
    expect(body.failure.diagnostics[0]?.message).toBe("the report body must not be empty");
  });

  test("normalizes a report into branded domain fields", () => {
    const normalized = normalizeContent({
      kind: "report",
      title: "Audit",
      markdown: "## Summary\n\nFast.",
    });
    expect(normalized._tag).toBe("Success");
    if (normalized._tag === "Failure") throw new Error(normalized.failure.diagnostics[0]?.message);
    expect(normalized.success.kind).toBe("report");
    if (normalized.success.kind !== "report") throw new Error("expected report");
    expect(String(normalized.success.title)).toBe("Audit");
    expect(String(normalized.success.markdown)).toBe("## Summary\n\nFast.");
  });

  test("a board payload with present optionals round-trips and absent keys stay absent", () => {
    const payload = {
      kind: "board",
      title: "t",
      sections: [
        {
          kind: "chart",
          heading: "h",
          chart: "bar",
          data: [{ label: "a", value: 1 }],
          note: "n",
        },
        { kind: "callout", heading: "c", tone: "info", markdown: "m" },
      ],
    };
    const decoded = Schema.decodeUnknownSync(Content)(payload);
    const encoded = Schema.encodeSync(Content)(decoded) as unknown as {
      sections: Array<Record<string, unknown>>;
    };
    expect(encoded.sections[0]).not.toHaveProperty("key");
    expect(encoded.sections[0]).not.toHaveProperty("unit");
    expect(encoded.sections[0]).toHaveProperty("note", "n");
    expect(encoded.sections[1]).not.toHaveProperty("key");
    expect(encoded.sections[1]).not.toHaveProperty("at");
    const normalized = normalizeContent(payload as never);
    expect(normalized._tag).toBe("Success");
  });

  test("explicit undefined optionals are refused at the wire boundary", () => {
    const absent = {
      action: "publish",
      content: {
        kind: "board",
        title: "t",
        sections: [{ kind: "evidence", heading: "h", source: { kind: "brain" } }],
      },
    };
    expect(decode(Input, absent)).toBe("Some");
    expect(
      decode(Input, {
        ...absent,
        content: {
          ...absent.content,
          sections: [{ ...absent.content.sections[0], key: undefined }],
        },
      }),
    ).toBe("None");
    expect(
      decode(Input, {
        ...absent,
        content: { ...absent.content, summary: undefined },
      }),
    ).toBe("None");
  });

  test("board sections tighten non-empty arrays, row widths, keys, and evidence sources", () => {
    const cases: Array<[string, unknown, string]> = [
      [
        "no sections",
        { kind: "board", title: "T", sections: [] },
        "the board must contain at least one section",
      ],
      [
        "empty kpi items",
        {
          kind: "board",
          title: "T",
          sections: [{ kind: "kpi", heading: "KPIs", items: [] }],
        },
        'KPI section "KPIs" has no items',
      ],
      [
        "empty chart data",
        {
          kind: "board",
          title: "T",
          sections: [{ kind: "chart", heading: "Chart", chart: "bar", data: [] }],
        },
        'Chart section "Chart" has no data points',
      ],
      [
        "empty table columns",
        {
          kind: "board",
          title: "T",
          sections: [{ kind: "table", heading: "T", columns: [], rows: [] }],
        },
        'Table section "T" has no columns',
      ],
      [
        "row width mismatch",
        {
          kind: "board",
          title: "T",
          sections: [{ kind: "table", heading: "T", columns: ["A", "B"], rows: [["one"]] }],
        },
        'Table section "T" row 1 has 1 cells; the table has 2 columns',
      ],
      [
        "duplicate keys",
        {
          kind: "board",
          title: "T",
          sections: [
            { kind: "callout", key: "same", heading: "A", markdown: "a" },
            { kind: "callout", key: "same", heading: "B", markdown: "b" },
          ],
        },
        'board section key "same" appears more than once',
      ],
      [
        "invalid key",
        {
          kind: "board",
          title: "T",
          sections: [{ kind: "callout", key: "Bad Key", heading: "A", markdown: "a" }],
        },
        'section key "Bad Key" must contain lowercase letters, digits, and dashes',
      ],
      [
        "blank ripwire impact target",
        {
          kind: "board",
          title: "T",
          sections: [
            {
              kind: "evidence",
              heading: "Impact",
              source: { kind: "ripwire", report: "impact", target: "  " },
            },
          ],
        },
        'Evidence section "Impact" uses source "ripwire-impact" and requires a symbol name in `target`',
      ],
    ];
    for (const [label, payload, message] of cases) {
      const normalized = normalizeContent(payload as never);
      expect({ label, ok: normalized._tag }).toEqual({ label, ok: "Failure" });
      if (normalized._tag === "Success") continue;
      expect(normalized.failure.diagnostics[0]?.message).toBe(message);
    }
  });

  test("evidence sections carry a typed source union", () => {
    expect(
      decode(Content, {
        kind: "board",
        title: "T",
        sections: [
          {
            kind: "evidence",
            heading: "Hotspots",
            source: { kind: "ripwire", report: "hotspots", limit: 10 },
          },
          {
            kind: "evidence",
            heading: "Impact",
            source: { kind: "ripwire", report: "impact", target: "main", limit: 5 },
          },
          { kind: "evidence", heading: "Brain", source: { kind: "brain" } },
          { kind: "evidence", heading: "Goal", source: { kind: "goal" } },
        ],
      }),
    ).toBe("Some");
    expect(
      decode(Content, {
        kind: "board",
        title: "T",
        sections: [{ kind: "evidence", heading: "Old", source: "brain" }],
      }),
    ).toBe("None");
  });
});

describe("commands and refusals", () => {
  test("commandFromInput validates ids and normalizes content before dispatch", () => {
    expect(
      commandFromInput({
        action: "update",
        id: "nope",
        content: { kind: "report", title: "T", markdown: "x" },
      })._tag,
    ).toBe("Failure");
    const update = commandFromInput({
      action: "update",
      id: "art_1",
      content: { kind: "report", title: "T", markdown: "x" },
    });
    expect(update._tag).toBe("Success");
    if (update._tag === "Failure") throw new Error("expected success");
    expect(update.success.action).toBe("update");
    if (update.success.action !== "update") throw new Error("expected update");
    expect(String(update.success.id)).toBe("art_1");

    const patch = commandFromInput({
      action: "patch",
      id: "art_2",
      patch: { kind: "page", ops: [{ op: "set-title", title: "New" }] },
    });
    expect(patch._tag).toBe("Success");
  });

  test("a refusal keeps the first diagnostic's sentence plus every diagnostic", () => {
    const failure = problem(
      diagnostic("canvas/empty", "the report title must not be empty", {
        repair: "pass a non-empty title",
      }),
      diagnostic("pr/unknown-path", "point 1 cites src/moved.ts, which is not in the diff"),
    );
    const output = refused(failure);
    expect(output.status).toBe("refused");
    expect(output.problem).toBe("the report title must not be empty");
    expect(output.diagnostics).toHaveLength(2);
    expect(output.diagnostics[0]?.repair).toBe("pass a non-empty title");
    expect(decode(Output, output)).toBe("Some");
  });

  test("Input decodes the new wire actions end to end", () => {
    expect(
      decode(Input, {
        action: "publish",
        content: { kind: "diagram", title: "T", takeaway: "k", mermaid: "flowchart LR\n A-->B" },
      }),
    ).toBe("Some");
    expect(
      decode(Input, {
        action: "publish",
        content: { kind: "report", title: "T", markdown: "m", extra: true },
      }),
    ).toBe("Some");
    expect(decode(Input, { action: "diff", target: { kind: "local" } })).toBe("None");
    expect(
      decode(Input, {
        action: "publish",
        content: { kind: "nocturna", days: 7, limit: 25 },
      }),
    ).toBe("Some");
  });

  test("ReportContent keeps absent optionals absent and refuses null", () => {
    expect(decode(ReportContent, { kind: "report", title: "t", markdown: "m" })).toBe("Some");
    expect(decode(ReportContent, { kind: "report", title: "t", markdown: null })).toBe("None");
  });
});
