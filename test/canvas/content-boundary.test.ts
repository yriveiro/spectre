import { describe, expect, test } from "bun:test";
import { Schema } from "effect";
import {
  BoardContent,
  BrainContent,
  CalloutSection,
  ChartSection,
  Citation,
  CodeSection,
  DiagramContent,
  DiagramSection,
  EvidenceSection,
  Group,
  Input,
  KpiCard,
  KpiSection,
  NocturnaContent,
  normalizeContent,
  PatchInput,
  PatchPlan,
  Point,
  Review,
  SessionContent,
  SetDiagramOp,
  TableSection,
  UpsertPointOp,
} from "../../tools/definitions/canvas/contract";
import { decodeCanvasState, encodeCanvasState } from "../../tools/definitions/canvas/patch";

const at = { path: "src/a.ts", side: "base", line: 1 } as const;

const pin = (
  label: string,
  schema: unknown,
  minimal: Record<string, unknown>,
  optionals: ReadonlyArray<string>,
) => {
  test(label, () => {
    expect(Schema.decodeUnknownOption(schema as never)(minimal)._tag).toBe("Some");
    const encoded = Schema.encodeSync(schema as never)(minimal as never) as Record<string, unknown>;
    for (const field of optionals) {
      expect(field in encoded).toBe(false);
      expect(
        Schema.decodeUnknownOption(schema as never)({ ...minimal, [field]: undefined })._tag,
      ).toBe("None");
      expect(() =>
        Schema.encodeSync(schema as never)({ ...minimal, [field]: undefined } as never),
      ).toThrow();
    }
  });
};

describe("canvas contract optionalKey wire boundary", () => {
  pin("Group.note", Group, { heading: "h", paths: [] }, ["note"]);
  pin("Point.requirement.note", Point, { kind: "requirement", text: "t", source: "s", at }, [
    "note",
  ]);
  pin("Point.change.note", Point, { kind: "change", text: "t", at }, ["note"]);
  pin("Point.question.note", Point, { kind: "question", text: "t", at }, ["note"]);
  pin("Review.unknowns", Review, { summary: "s", groups: [], points: [] }, ["unknowns"]);
  pin(
    "DiagramContent.caption",
    DiagramContent,
    { kind: "diagram", title: "t", takeaway: "k", mermaid: "m" },
    ["caption"],
  );
  pin("Citation optionals", Citation, { path: "p" }, ["line", "symbol"]);
  pin("KpiCard optionals", KpiCard, { label: "l", value: "v" }, ["delta", "tone"]);
  pin("KpiSection.key", KpiSection, { kind: "kpi", heading: "h", items: [] }, ["key"]);
  pin(
    "ChartSection optionals",
    ChartSection,
    { kind: "chart", heading: "h", chart: "bar", data: [] },
    ["key", "unit", "note"],
  );
  pin(
    "TableSection optionals",
    TableSection,
    { kind: "table", heading: "h", columns: [], rows: [] },
    ["key", "note"],
  );
  pin("DiagramSection optionals", DiagramSection, { kind: "diagram", heading: "h", mermaid: "m" }, [
    "key",
    "caption",
  ]);
  pin("CodeSection optionals", CodeSection, { kind: "code", heading: "h", code: "c" }, [
    "key",
    "language",
    "at",
  ]);
  pin(
    "CalloutSection optionals",
    CalloutSection,
    { kind: "callout", heading: "h", markdown: "m" },
    ["key", "tone", "at"],
  );
  pin(
    "EvidenceSection optionals",
    EvidenceSection,
    { kind: "evidence", heading: "h", source: { kind: "brain" } },
    ["key", "note"],
  );
  pin("BoardContent.summary", BoardContent, { kind: "board", title: "t", sections: [] }, [
    "summary",
  ]);
  pin("BrainContent.focus", BrainContent, { kind: "brain" }, ["focus"]);
  pin("SessionContent optionals", SessionContent, { kind: "session" }, [
    "sessionID",
    "includeChildren",
  ]);
  pin("NocturnaContent optionals", NocturnaContent, { kind: "nocturna" }, [
    "days",
    "limit",
    "includeAnalyzed",
  ]);
  pin("SetDiagramOp optionals", SetDiagramOp, { op: "set-diagram", mermaid: "m" }, [
    "takeaway",
    "caption",
  ]);
  pin(
    "UpsertPointOp.index",
    UpsertPointOp,
    { op: "upsert-point", point: { kind: "question", text: "t", at } },
    ["index"],
  );

  test("a board payload with present optionals round-trips and keeps absent keys absent", () => {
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
    const decoded = Schema.decodeUnknownSync(BoardContent)(payload);
    const encoded = Schema.encodeSync(BoardContent)(decoded) as unknown as {
      sections: Array<Record<string, unknown>>;
    };
    expect(encoded.sections[0]).not.toHaveProperty("key");
    expect(encoded.sections[0]).not.toHaveProperty("unit");
    expect(encoded.sections[0]).toHaveProperty("note", "n");
    expect(encoded.sections[1]).not.toHaveProperty("key");
    expect(encoded.sections[1]).not.toHaveProperty("at");
    expect(Schema.decodeUnknownOption(BoardContent)(encoded)._tag).toBe("Some");
  });
});

describe("union-level decode surfaces", () => {
  test("Input refuses explicit undefined in diff targets and publish content", () => {
    expect(
      Schema.decodeUnknownOption(Input)({
        action: "diff",
        target: { kind: "local", base: "main", head: undefined },
      })._tag,
    ).toBe("None");
    expect(
      Schema.decodeUnknownOption(Input)({
        action: "diff",
        target: { kind: "local", base: "main", head: "feature" },
      })._tag,
    ).toBe("Some");
    const publish = {
      action: "publish",
      content: {
        kind: "board",
        title: "t",
        sections: [{ kind: "evidence", heading: "h", source: { kind: "brain" }, key: undefined }],
      },
    };
    expect(Schema.decodeUnknownOption(Input)(publish)._tag).toBe("None");
    const absent = {
      ...publish,
      content: {
        ...publish.content,
        sections: [{ kind: "evidence", heading: "h", source: { kind: "brain" } }],
      },
    };
    expect(Schema.decodeUnknownOption(Input)(absent)._tag).toBe("Some");
  });

  test("PatchInput union refuses explicit undefined upsert index", () => {
    const base = {
      action: "patch",
      id: "art_x",
      patch: {
        kind: "pr",
        ops: [
          {
            op: "upsert-point",
            point: { kind: "question", text: "t", at: { path: "p", side: "base", line: 1 } },
          },
        ],
      },
    };
    expect(Schema.decodeUnknownOption(PatchInput)(base)._tag).toBe("Some");
    const withIndex = {
      ...base,
      patch: {
        kind: "pr",
        ops: base.patch.ops.map((op) => ({ ...op, index: undefined })),
      },
    };
    expect(Schema.decodeUnknownOption(PatchInput)(withIndex)._tag).toBe("None");
  });

  test("a stored artifact with absent optionals decodes, a null optional is refused", () => {
    const normalized = normalizeContent({
      kind: "board",
      title: "t",
      sections: [{ kind: "kpi", heading: "h", items: [{ label: "l", value: "v" }] }],
    });
    expect(normalized._tag).toBe("Success");
    if (normalized._tag === "Failure") return;
    if (
      normalized.success.kind === "brain" ||
      normalized.success.kind === "session" ||
      normalized.success.kind === "nocturna"
    )
      return;
    const state = encodeCanvasState(normalized.success);
    const decoded = decodeCanvasState({ ".spectre-canvas.json": state });
    expect(decoded._tag).toBe("Success");
    const envelope = JSON.parse(state) as { version: number; document: Record<string, unknown> };
    envelope.document.summary = null;
    const refused = decodeCanvasState({
      ".spectre-canvas.json": JSON.stringify(envelope),
    });
    expect(refused._tag).toBe("Failure");
  });

  test("every PatchPlan arm carries only its legal ops", () => {
    expect(Schema.decodeUnknownOption(PatchPlan)({ kind: "report", ops: [] })._tag).toBe("Some");
    expect(
      Schema.decodeUnknownOption(PatchPlan)({
        kind: "board",
        ops: [{ op: "remove-point", index: 1 }],
      })._tag,
    ).toBe("None");
  });
});
