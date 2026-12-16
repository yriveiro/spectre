import { describe, expect, test } from "bun:test";
import {
  type BoardDocument,
  normalizeContent,
  type StoredDocument,
} from "../../tools/definitions/canvas/contract";
import {
  applyPatch,
  CANVAS_STATE_FILE,
  decodeCanvasState,
  encodeCanvasState,
} from "../../tools/definitions/canvas/patch";
import { problemMessage } from "../../tools/definitions/canvas/problem";

const stored = (content: unknown): StoredDocument => {
  const normalized = normalizeContent(content as never);
  if (normalized._tag === "Failure") throw new Error(problemMessage(normalized.failure));
  if (
    normalized.success.kind === "brain" ||
    normalized.success.kind === "session" ||
    normalized.success.kind === "nocturna"
  )
    throw new Error("expected a stored document");
  return normalized.success;
};

describe("state envelope codec", () => {
  test("round-trips a normalized report through a version 1 envelope", () => {
    const original = stored({
      kind: "report",
      title: "Latency Audit",
      markdown: "## Summary\n\nFast.\n\n## Details\n\nNumbers.\n",
    });
    const encoded = encodeCanvasState(original);
    expect(JSON.parse(encoded)).toEqual({ version: 1, document: original });
    const decoded = decodeCanvasState({ [CANVAS_STATE_FILE]: encoded });
    expect(decoded._tag).toBe("Success");
    if (decoded._tag === "Failure") throw new Error(problemMessage(decoded.failure));
    expect(decoded.success).toEqual(original);
  });

  test("accepts a legacy bare StoredContent file and writes version 1 on the next encode", () => {
    const bare = {
      kind: "report",
      title: "Legacy",
      markdown: "## Summary\n\nOld.",
    };
    const decoded = decodeCanvasState({ [CANVAS_STATE_FILE]: JSON.stringify(bare) });
    expect(decoded._tag).toBe("Success");
    if (decoded._tag === "Failure") throw new Error(problemMessage(decoded.failure));
    expect(decoded.success.kind).toBe("report");
    expect(JSON.parse(encodeCanvasState(decoded.success))).toMatchObject({ version: 1 });
  });

  test("refuses a missing state file, invalid JSON, wrong shape, or unresolved nocturna", () => {
    const missing = decodeCanvasState({ "index.html": "<html></html>" });
    expect(missing._tag).toBe("Failure");
    if (missing._tag === "Failure")
      expect(missing.failure.diagnostics[0]?.message).toBe(
        "artifact has no .spectre-canvas.json state file; re-publish with `update` once before using `patch`",
      );
    const badJson = decodeCanvasState({ [CANVAS_STATE_FILE]: "{broken" });
    expect(badJson._tag).toBe("Failure");
    const nocturna = decodeCanvasState({
      [CANVAS_STATE_FILE]: JSON.stringify({ kind: "nocturna", days: 7, limit: 25 }),
    });
    expect(nocturna._tag).toBe("Failure");
    const wrongVersion = decodeCanvasState({
      [CANVAS_STATE_FILE]: JSON.stringify({
        version: 2,
        document: { kind: "page", title: "t", html: "<html></html>" },
      }),
    });
    expect(wrongVersion._tag).toBe("Failure");
  });
});

describe("kind-indexed applyPatch", () => {
  test("rejects a plan whose kind disagrees with the stored document before any op", () => {
    const board = stored({
      kind: "board",
      title: "Board",
      sections: [{ kind: "kpi", heading: "KPIs", items: [{ label: "Count", value: "1" }] }],
    });
    const result = applyPatch(board, {
      kind: "report",
      ops: [{ op: "set-title", title: "New" }],
    });
    expect(result._tag).toBe("Failure");
    if (result._tag === "Failure") {
      expect(result.failure.diagnostics[0]?.code).toBe("patch/kind-mismatch");
      expect(result.failure.diagnostics[0]?.message).toContain('"report"');
      expect(result.failure.diagnostics[0]?.message).toContain('"board"');
    }
  });

  test("rejects an empty ops list", () => {
    const report = stored({ kind: "report", title: "T", markdown: "## A\n\nx" });
    const result = applyPatch(report, { kind: "report", ops: [] });
    expect(result._tag).toBe("Failure");
    if (result._tag === "Failure")
      expect(result.failure.diagnostics[0]?.message).toBe(
        "patch requires at least one operation in `ops`",
      );
  });

  test("patches a report's title, section by heading, and appended markdown", () => {
    const initial = stored({
      kind: "report",
      title: "Initial Title",
      markdown:
        "## Summary\n\nOld summary.\n\n### Nested\n\nKeep nested.\n\n## Limits\n\nOld limit.\n",
    });
    const patched = applyPatch(initial, {
      kind: "report",
      ops: [
        { op: "set-title", title: "Updated Title" },
        { op: "replace-section", heading: "Summary", markdown: "New **highlighted** summary." },
        { op: "append-markdown", markdown: "## Next Steps\n\nShip it." },
      ],
    });
    expect(patched._tag).toBe("Success");
    if (patched._tag === "Failure") throw new Error(problemMessage(patched.failure));
    if (patched.success.kind !== "report") throw new Error("expected report");
    expect(String(patched.success.title)).toBe("Updated Title");
    expect(patched.success.markdown).toContain("New **highlighted** summary.");
    expect(patched.success.markdown).not.toContain("Old summary.");
    expect(patched.success.markdown).toContain("## Limits\n\nOld limit.");
    expect(patched.success.markdown).toContain("## Next Steps\n\nShip it.");
    expect(patched.success.markdown).not.toContain("Keep nested.");
    expect(initial.kind === "report" && initial.markdown).toContain("Old summary.");
  });

  test("a missing replace-section heading refuses and names the available headings in repair", () => {
    const initial = stored({
      kind: "report",
      title: "T",
      markdown: "## Summary\n\nOld.\n\n## Limits\n\nOld.",
    });
    const result = applyPatch(initial, {
      kind: "report",
      ops: [{ op: "replace-section", heading: "Missing", markdown: "New" }],
    });
    expect(result._tag).toBe("Failure");
    if (result._tag === "Failure") {
      expect(result.failure.diagnostics[0]?.code).toBe("patch/heading-not-found");
      expect(result.failure.diagnostics[0]?.message).toBe(
        'heading "Missing" was not found in the report markdown',
      );
      expect(result.failure.diagnostics[0]?.repair).toContain("Summary, Limits");
    }
  });

  test("patches a diagram title, Mermaid source, takeaway, and caption", () => {
    const initial = stored({
      kind: "diagram",
      title: "Publish path",
      takeaway: "One path.",
      mermaid: "flowchart LR\n  A --> B",
    });
    const result = applyPatch(initial, {
      kind: "diagram",
      ops: [
        { op: "set-title", title: "New path" },
        {
          op: "set-diagram",
          mermaid: "flowchart LR\n  A --> B --> C",
          takeaway: "Two hops.",
          caption: "Updated.",
        },
      ],
    });
    expect(result._tag).toBe("Success");
    if (result._tag === "Failure") throw new Error(problemMessage(result.failure));
    if (result.success.kind !== "diagram") throw new Error("expected diagram");
    expect(String(result.success.title)).toBe("New path");
    expect(String(result.success.takeaway)).toBe("Two hops.");
    expect(String(result.success.mermaid)).toBe("flowchart LR\n  A --> B --> C");
    expect(result.success.caption).toBe("Updated.");
  });

  test("patches a PR canvas with upsert-point, remove-point, upsert-group, and set-summary", () => {
    const initial = stored({
      kind: "pr",
      token: "pr-7-abcdef0-123456",
      review: {
        summary: "Initial PR summary",
        groups: [{ heading: "Core", paths: ["src/a.ts"] }],
        points: [
          {
            kind: "change",
            text: "First point",
            at: { path: "src/a.ts", side: "head", line: 1 },
          },
        ],
      },
    });
    const patched = applyPatch(initial, {
      kind: "pr",
      ops: [
        { op: "set-summary", summary: "Refined PR summary" },
        {
          op: "upsert-point",
          point: {
            kind: "question",
            text: "Second point",
            at: { path: "src/a.ts", side: "head", line: 1 },
          },
        },
        { op: "remove-point", index: 1 },
        { op: "upsert-group", group: { heading: "Tests", paths: ["test/a.test.ts"] } },
      ],
    });
    expect(patched._tag).toBe("Success");
    if (patched._tag === "Failure") throw new Error(problemMessage(patched.failure));
    if (patched.success.kind !== "pr") throw new Error("expected pr");
    expect(patched.success.review.summary).toBe("Refined PR summary");
    expect(patched.success.review.points).toHaveLength(1);
    expect(patched.success.review.points[0]?.text).toBe("Second point");
    expect(patched.success.review.groups).toHaveLength(2);
  });

  test("out-of-range point indices refuse with the valid range", () => {
    const initial = stored({
      kind: "pr",
      token: "pr-7-abcdef0-123456",
      review: {
        summary: "s",
        groups: [],
        points: [
          {
            kind: "change",
            text: "First",
            at: { path: "src/a.ts", side: "head", line: 1 },
          },
        ],
      },
    });
    const badRemove = applyPatch(initial, {
      kind: "pr",
      ops: [{ op: "remove-point", index: 2 }],
    });
    expect(badRemove._tag).toBe("Failure");
    if (badRemove._tag === "Failure")
      expect(badRemove.failure.diagnostics[0]?.message).toBe(
        "remove-point index 2 is out of range (1..1)",
      );
    const badUpsert = applyPatch(initial, {
      kind: "pr",
      ops: [
        {
          op: "upsert-point",
          index: 5,
          point: {
            kind: "change",
            text: "Second",
            at: { path: "src/a.ts", side: "head", line: 1 },
          },
        },
      ],
    });
    expect(badUpsert._tag).toBe("Failure");
    if (badUpsert._tag === "Failure")
      expect(badUpsert.failure.diagnostics[0]?.message).toBe(
        "upsert-point index 5 is out of range (1..2)",
      );
  });

  test("patches a board canvas by upserting and removing sections by key and heading", () => {
    const initial = stored({
      kind: "board",
      title: "Engineering Board",
      sections: [
        {
          key: "s1",
          kind: "kpi",
          heading: "KPIs",
          items: [{ label: "Speed", value: "10ms" }],
        },
        {
          key: "s2",
          kind: "table",
          heading: "Matrix",
          columns: ["A"],
          rows: [["1"]],
        },
      ],
    });
    const patched = applyPatch(initial, {
      kind: "board",
      ops: [
        {
          op: "upsert-board-section",
          section: {
            key: "s1",
            kind: "kpi",
            heading: "KPIs",
            items: [{ label: "Speed", value: "4ms", tone: "good" }],
          },
        },
        { op: "remove-board-section", target: "s2" },
      ],
    });
    expect(patched._tag).toBe("Success");
    if (patched._tag === "Failure") throw new Error(problemMessage(patched.failure));
    if (patched.success.kind !== "board") throw new Error("expected board");
    expect(patched.success.sections).toHaveLength(1);
    const first = patched.success.sections[0];
    if (first?.kind !== "kpi") throw new Error("expected kpi");
    expect(first.items[0]?.value).toBe("4ms");
    expect(String(first.key)).toBe("s1");
  });

  test("upserts a board section by heading when no key matches and refuses removing the last one", () => {
    const initial = stored({
      kind: "board",
      title: "Board",
      sections: [
        {
          kind: "callout",
          heading: "Risks",
          markdown: "Old risk.",
        },
      ],
    });
    const replaced = applyPatch(initial, {
      kind: "board",
      ops: [
        {
          op: "upsert-board-section",
          section: { kind: "callout", heading: "risks", markdown: "New risk." },
        },
      ],
    });
    expect(replaced._tag).toBe("Success");
    if (replaced._tag === "Failure") throw new Error(problemMessage(replaced.failure));
    if (replaced.success.kind !== "board") throw new Error("expected board");
    expect(replaced.success.sections).toHaveLength(1);
    expect(replaced.success.sections[0]?.heading).toBe("risks");

    const last = applyPatch(initial, {
      kind: "board",
      ops: [{ op: "remove-board-section", target: "Risks" }],
    });
    expect(last._tag).toBe("Failure");
    if (last._tag === "Failure")
      expect(last.failure.diagnostics[0]?.message).toBe(
        "removing that section would leave the board empty",
      );

    const missing = applyPatch(initial, {
      kind: "board",
      ops: [{ op: "remove-board-section", target: "Nope" }],
    });
    expect(missing._tag).toBe("Failure");
    if (missing._tag === "Failure")
      expect(missing.failure.diagnostics[0]?.message).toBe('board section "Nope" was not found');
  });

  test("page patches only set-title and typed sources survive board patches", () => {
    const page = stored({
      kind: "page",
      title: "Custom",
      html: "<!doctype html><html><body>x</body></html>",
    });
    const renamed = applyPatch(page, {
      kind: "page",
      ops: [{ op: "set-title", title: "Renamed" }],
    });
    expect(renamed._tag).toBe("Success");
    const board = stored({
      kind: "board",
      title: "B",
      sections: [{ kind: "evidence", heading: "Goal", source: { kind: "goal" } }],
    });
    const updated = applyPatch(board, {
      kind: "board",
      ops: [
        {
          op: "upsert-board-section",
          section: {
            kind: "evidence",
            key: "hot",
            heading: "Hotspots",
            source: { kind: "ripwire", report: "hotspots", limit: 10 },
          },
        },
      ],
    });
    expect(updated._tag).toBe("Success");
    if (updated._tag === "Failure") throw new Error(problemMessage(updated.failure));
    const doc = updated.success as BoardDocument;
    expect(doc.sections).toHaveLength(2);
    expect(doc.sections[1]?.kind).toBe("evidence");
  });
});
