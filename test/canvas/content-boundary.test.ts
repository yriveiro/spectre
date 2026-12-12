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
  DiffInput,
  EvidenceSection,
  Group,
  KpiCard,
  KpiSection,
  NocturnaContent,
  PatchOp,
  Point,
  Review,
  SessionContent,
  TableSection,
} from "../../tools/definitions/canvas/content";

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

describe("canvas content optionalKey wire boundary", () => {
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
  pin("KpiSection.id", KpiSection, { kind: "kpi", heading: "h", items: [] }, ["id"]);
  pin(
    "ChartSection optionals",
    ChartSection,
    { kind: "chart", heading: "h", chart: "bar", data: [] },
    ["id", "unit", "note"],
  );
  pin(
    "TableSection optionals",
    TableSection,
    { kind: "table", heading: "h", columns: [], rows: [] },
    ["id", "note"],
  );
  pin("DiagramSection optionals", DiagramSection, { kind: "diagram", heading: "h", mermaid: "m" }, [
    "id",
    "caption",
  ]);
  pin("CodeSection optionals", CodeSection, { kind: "code", heading: "h", code: "c" }, [
    "id",
    "language",
    "at",
  ]);
  pin(
    "CalloutSection optionals",
    CalloutSection,
    { kind: "callout", heading: "h", markdown: "m" },
    ["id", "tone", "at"],
  );
  pin(
    "EvidenceSection optionals",
    EvidenceSection,
    { kind: "evidence", heading: "h", source: "brain" },
    ["id", "target", "limit", "note"],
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
  pin("DiffInput optionals", DiffInput, { action: "diff" }, ["pr", "url", "base", "head"]);
  pin("PatchOp.set-diagram optionals", PatchOp, { op: "set-diagram", mermaid: "m" }, [
    "takeaway",
    "caption",
  ]);
  pin(
    "PatchOp.upsert-point.index",
    PatchOp,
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
    expect(encoded.sections[0]).not.toHaveProperty("id");
    expect(encoded.sections[0]).not.toHaveProperty("unit");
    expect(encoded.sections[0]).toHaveProperty("note", "n");
    expect(encoded.sections[1]).not.toHaveProperty("id");
    expect(encoded.sections[1]).not.toHaveProperty("at");
    expect(Schema.decodeUnknownOption(BoardContent)(encoded)._tag).toBe("Some");
  });
});
