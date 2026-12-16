import { Schema } from "effect";
import {
  type BoardDocument,
  type BoardPatchOp,
  type BoardSection,
  body,
  type DiagramDocument,
  type DiagramPatchOp,
  isStoredDocument,
  type LayoutPatchOp,
  mermaid,
  normalizeBoardSection,
  normalizeContent,
  type PagePatchOp,
  type PatchPlan,
  type PrDocument,
  type PrPatchOp,
  type ReportDocument,
  type ReportPatchOp,
  StoredContent,
  type StoredDocument,
  title,
} from "./contract";
import { diagnostic, fail, type Outcome, succeed } from "./problem";

/**
 * `.spectre-canvas.json` state codec and the kind-indexed patch engine. State
 * is a versioned envelope carrying the authored stored document only; legacy
 * bare StoredContent artifacts still decode and are upgraded on their next
 * write. Patch operations are typed per stored kind, so an impossible op is a
 * wire decode failure rather than a runtime refusal.
 */

export const CANVAS_STATE_FILE = ".spectre-canvas.json";

export const CanvasState = Schema.Struct({
  version: Schema.Literals([1]),
  document: StoredContent,
});
export type CanvasState = Schema.Schema.Type<typeof CanvasState>;

const DecodableState = Schema.Union([CanvasState, StoredContent]);

export const encodeCanvasState = (document: StoredDocument): string =>
  `${JSON.stringify({ version: 1, document }, null, 2)}\n`;

const stateInvalid = (message: string): Outcome<never> =>
  fail(diagnostic("canvas/state-invalid", message));

export const decodeCanvasState = (
  files: Readonly<Record<string, string>>,
): Outcome<StoredDocument> => {
  const rawText = files[CANVAS_STATE_FILE];
  if (rawText === undefined)
    return fail(
      diagnostic(
        "canvas/state-missing",
        `artifact has no ${CANVAS_STATE_FILE} state file; re-publish with \`update\` once before using \`patch\``,
        { repair: "call update with the desired content once to seed state, then patch" },
      ),
    );
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return stateInvalid(`${CANVAS_STATE_FILE} is not valid JSON`);
  }
  const decoded = Schema.decodeUnknownOption(DecodableState)(parsed);
  if (decoded._tag === "None")
    return stateInvalid(`${CANVAS_STATE_FILE} does not match the Canvas StoredContent schema`);
  const wire =
    "version" in decoded.value && "document" in decoded.value
      ? decoded.value.document
      : decoded.value;
  const normalized = normalizeContent(wire as never);
  if (normalized._tag === "Failure")
    return fail(
      diagnostic(
        "canvas/state-invalid",
        `${CANVAS_STATE_FILE} does not match the Canvas StoredContent schema`,
      ),
    );
  if (!isStoredDocument(normalized.success))
    return stateInvalid(`${CANVAS_STATE_FILE} does not match the Canvas StoredContent schema`);
  return succeed(normalized.success);
};

const headingNames = (markdown: string): ReadonlyArray<string> => {
  const names: Array<string> = [];
  for (const line of markdown.split("\n")) {
    const match = /^(#{1,6})\s+(.*)$/.exec(line);
    const name = match?.[2]?.trim();
    if (name !== undefined && name !== "") names.push(name);
  }
  return names;
};

type MarkdownHeading = {
  readonly index: number;
  readonly level: number;
  readonly text: string;
};

const markdownHeadings = (lines: ReadonlyArray<string>): ReadonlyArray<MarkdownHeading> => {
  const found: Array<MarkdownHeading> = [];
  for (const [index, line] of lines.entries()) {
    const match = /^(#{1,6})\s+(.*)$/.exec(line);
    if (match === null) continue;
    found.push({
      index,
      level: (match[1] ?? "").length,
      text: (match[2] ?? "").trim().toLowerCase(),
    });
  }
  return found;
};

const missingHeading = (source: string, targetHeading: string): Outcome<never> => {
  const available = headingNames(source);
  return fail(
    diagnostic(
      "patch/heading-not-found",
      `heading "${targetHeading}" was not found in the report markdown`,
      {
        repair:
          available.length === 0
            ? "the report has no headings; use append-markdown instead"
            : `use one of the report headings: ${available.join(", ")}`,
      },
    ),
  );
};

const replaceMarkdownSection = (
  source: string,
  targetHeading: string,
  replacementBody: string,
): Outcome<string> => {
  const normalizedTarget = targetHeading
    .trim()
    .replace(/^#+\s*/, "")
    .toLowerCase();
  const lines = source.split("\n");
  const headings = markdownHeadings(lines);
  const start = headings.find((heading) => heading.text === normalizedTarget);
  if (start === undefined) return missingHeading(source, targetHeading);
  const end = headings.find(
    (heading) => heading.index > start.index && heading.level <= start.level,
  );
  const before = lines.slice(0, start.index + 1);
  const after = end === undefined ? [] : lines.slice(end.index);
  return succeed([...before, "", replacementBody.trim(), "", ...after].join("\n"));
};

const applySetTitle = <A extends { readonly title: unknown }>(
  current: A,
  rawTitle: string,
): Outcome<A> => {
  const checked = title(rawTitle, "set-title requires a non-empty title");
  if (checked._tag === "Failure") return checked;
  return succeed({ ...current, title: checked.success });
};

const applyReportOp = (current: ReportDocument, op: ReportPatchOp): Outcome<ReportDocument> => {
  switch (op.op) {
    case "set-title":
      return applySetTitle(current, op.title);
    case "append-markdown":
      return succeed({
        ...current,
        markdown:
          `${current.markdown.trimEnd()}\n\n${op.markdown.trim()}\n` as ReportDocument["markdown"],
      });
    case "replace-section": {
      const replaced = replaceMarkdownSection(current.markdown, op.heading, op.markdown);
      if (replaced._tag === "Failure") return replaced;
      return succeed({ ...current, markdown: replaced.success as ReportDocument["markdown"] });
    }
    default: {
      const _exhaustive: never = op;
      return _exhaustive;
    }
  }
};

const applyDiagramOp = (current: DiagramDocument, op: DiagramPatchOp): Outcome<DiagramDocument> => {
  switch (op.op) {
    case "set-title":
      return applySetTitle(current, op.title);
    case "set-diagram": {
      const source = mermaid(op.mermaid, "set-diagram requires a non-empty mermaid source");
      if (source._tag === "Failure") return source;
      let takeaway = current.takeaway;
      if (op.takeaway !== undefined) {
        const checked = body(
          op.takeaway,
          "set-diagram requires a non-empty takeaway when it is provided",
        );
        if (checked._tag === "Failure") return checked;
        takeaway = checked.success;
      }
      return succeed({
        ...current,
        mermaid: source.success,
        takeaway,
        ...(op.caption === undefined ? {} : { caption: op.caption }),
      });
    }
    default: {
      const _exhaustive: never = op;
      return _exhaustive;
    }
  }
};

const upsertPrPoint = (
  current: PrDocument,
  op: Extract<PrPatchOp, { op: "upsert-point" }>,
): Outcome<PrDocument> => {
  const points = [...current.review.points];
  if (op.index === undefined)
    return succeed({ ...current, review: { ...current.review, points: [...points, op.point] } });
  const idx = op.index - 1;
  if (!Number.isInteger(op.index) || idx < 0 || idx > points.length)
    return fail(
      diagnostic(
        "patch/index",
        `upsert-point index ${op.index} is out of range (1..${points.length + 1})`,
        { repair: `use an index from 1 to ${points.length + 1}, or omit index to append` },
      ),
    );
  if (idx === points.length) points.push(op.point);
  else points[idx] = op.point;
  return succeed({ ...current, review: { ...current.review, points } });
};

const applyPrOp = (current: PrDocument, op: PrPatchOp): Outcome<PrDocument> => {
  switch (op.op) {
    case "set-summary":
      return succeed({ ...current, review: { ...current.review, summary: op.summary } });
    case "upsert-point":
      return upsertPrPoint(current, op);
    case "remove-point": {
      const idx = op.index - 1;
      if (!Number.isInteger(op.index) || idx < 0 || idx >= current.review.points.length)
        return fail(
          diagnostic(
            "patch/index",
            `remove-point index ${op.index} is out of range (1..${current.review.points.length})`,
            { repair: `use an index from 1 to ${current.review.points.length}` },
          ),
        );
      const points = current.review.points.filter((_, i) => i !== idx);
      return succeed({ ...current, review: { ...current.review, points } });
    }
    case "upsert-group": {
      const groups = [...current.review.groups];
      const existing = groups.findIndex((one) => one.heading === op.group.heading);
      if (existing === -1) groups.push(op.group);
      else groups[existing] = op.group;
      return succeed({ ...current, review: { ...current.review, groups } });
    }
    default: {
      const _exhaustive: never = op;
      return _exhaustive;
    }
  }
};

const upsertBoardSection = (
  current: BoardDocument,
  section: BoardSection,
): Outcome<BoardDocument> => {
  const normalized = normalizeBoardSection(section);
  if (normalized._tag === "Failure") return normalized;
  const next = normalized.success;
  const sections = [...current.sections];
  const matchIndex = sections.findIndex(
    (one) =>
      (next.key !== undefined && one.key === next.key) ||
      one.heading.toLowerCase() === next.heading.toLowerCase(),
  );
  if (matchIndex === -1) sections.push(next);
  else sections[matchIndex] = next;
  const first = sections[0];
  if (first === undefined)
    return fail(diagnostic("canvas/empty", "the board must contain at least one section"));
  return succeed({ ...current, sections: [first, ...sections.slice(1)] });
};

const removeBoardSection = (
  current: BoardDocument,
  targetLabel: string,
): Outcome<BoardDocument> => {
  const target = targetLabel.trim().toLowerCase();
  const matches = (one: BoardDocument["sections"][number]): boolean =>
    (one.key ?? "").toLowerCase() === target || one.heading.toLowerCase() === target;
  const next = current.sections.filter((one) => !matches(one));
  if (next.length === current.sections.length)
    return fail(
      diagnostic("patch/target", `board section "${targetLabel}" was not found`, {
        repair: "pass a section key or heading from the stored board",
      }),
    );
  if (next.length === 0)
    return fail(
      diagnostic("patch/last-section", "removing that section would leave the board empty", {
        repair: "keep at least one section; upsert a replacement before removing this one",
      }),
    );
  const first = next[0];
  if (first === undefined)
    return fail(
      diagnostic("patch/last-section", "removing that section would leave the board empty"),
    );
  return succeed({ ...current, sections: [first, ...next.slice(1)] });
};

const applyBoardOp = (current: BoardDocument, op: BoardPatchOp): Outcome<BoardDocument> => {
  switch (op.op) {
    case "set-title":
      return applySetTitle(current, op.title);
    case "set-summary":
      return succeed({ ...current, summary: op.summary });
    case "upsert-board-section":
      return upsertBoardSection(current, op.section as BoardSection);
    case "remove-board-section":
      return removeBoardSection(current, op.target);
    default: {
      const _exhaustive: never = op;
      return _exhaustive;
    }
  }
};

/**
 * Apply a kind-indexed patch plan. Operations compose left-to-right on an
 * immutable value; the first refusal leaves the caller's document untouched.
 */
export const applyPatch = (document: StoredDocument, plan: PatchPlan): Outcome<StoredDocument> => {
  if (document.kind !== plan.kind)
    return fail(
      diagnostic(
        "patch/kind-mismatch",
        `patch plan is for a "${plan.kind}" canvas, but the stored canvas is "${document.kind}"`,
        { repair: `send a "${document.kind}" patch plan, or update the artifact with new content` },
      ),
    );
  if (plan.ops.length === 0)
    return fail(
      diagnostic("patch/empty", "patch requires at least one operation in `ops`", {
        repair: "include at least one patch operation",
      }),
    );

  let current: StoredDocument = document;
  for (const op of plan.ops) {
    switch (plan.kind) {
      case "report":
        if (current.kind !== "report") break;
        {
          const next = applyReportOp(current, op as never);
          if (next._tag === "Failure") return next;
          current = next.success;
        }
        break;
      case "diagram":
        if (current.kind !== "diagram") break;
        {
          const next = applyDiagramOp(current, op as never);
          if (next._tag === "Failure") return next;
          current = next.success;
        }
        break;
      case "page":
        if (current.kind !== "page") break;
        {
          const next = applySetTitle(current, (op as PagePatchOp).title);
          if (next._tag === "Failure") return next;
          current = next.success;
        }
        break;
      case "layout":
        if (current.kind !== "layout") break;
        {
          const next = applySetTitle(current, (op as LayoutPatchOp).title);
          if (next._tag === "Failure") return next;
          current = next.success;
        }
        break;
      case "pr":
        if (current.kind !== "pr") break;
        {
          const next = applyPrOp(current, op as never);
          if (next._tag === "Failure") return next;
          current = next.success;
        }
        break;
      case "board":
        if (current.kind !== "board") break;
        {
          const next = applyBoardOp(current, op as never);
          if (next._tag === "Failure") return next;
          current = next.success;
        }
        break;
      default: {
        const _exhaustive: never = plan;
        return _exhaustive;
      }
    }
  }
  return succeed(current);
};
