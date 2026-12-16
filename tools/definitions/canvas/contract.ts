import { Schema } from "effect";
import {
  type DiagnosticCode,
  diagnostic,
  fail,
  type Outcome,
  type Problem,
  primaryMessage,
  problem,
  succeed,
} from "./problem";

/**
 * The canvas wire contract and its smart constructors. Wire schemas stay
 * permissive (plain JSON fields, `optionalKey` only) so invalid input reaches
 * `execute` and becomes an ordered refusal; the domain types below carry the
 * brands and non-empty arrays that make invalid states unrepresentable once
 * `normalizeContent` has accepted a payload.
 */

// ---------------------------------------------------------------------------
// Branded primitives and smart constructors
// ---------------------------------------------------------------------------

export const Title = Schema.String.pipe(Schema.brand("Canvas.Title"));
export type Title = Schema.Schema.Type<typeof Title>;

export const Body = Schema.String.pipe(Schema.brand("Canvas.Body"));
export type Body = Schema.Schema.Type<typeof Body>;

export const Mermaid = Schema.String.pipe(Schema.brand("Canvas.Mermaid"));
export type Mermaid = Schema.Schema.Type<typeof Mermaid>;

export const ArtifactId = Schema.String.pipe(Schema.brand("Canvas.ArtifactId"));
export type ArtifactId = Schema.Schema.Type<typeof ArtifactId>;

export const EvidenceToken = Schema.String.pipe(Schema.brand("Canvas.EvidenceToken"));
export type EvidenceToken = Schema.Schema.Type<typeof EvidenceToken>;

export const Ref = Schema.String.pipe(Schema.brand("Canvas.Ref"));
export type Ref = Schema.Schema.Type<typeof Ref>;

export const PrNumber = Schema.Int.pipe(Schema.brand("Canvas.PrNumber"));
export type PrNumber = Schema.Schema.Type<typeof PrNumber>;

export const RelativePath = Schema.String.pipe(Schema.brand("Canvas.RelativePath"));
export type RelativePath = Schema.Schema.Type<typeof RelativePath>;

export const LineNumber = Schema.Int.pipe(Schema.brand("Canvas.LineNumber"));
export type LineNumber = Schema.Schema.Type<typeof LineNumber>;

export const SectionKey = Schema.String.pipe(Schema.brand("Canvas.SectionKey"));
export type SectionKey = Schema.Schema.Type<typeof SectionKey>;

export type NonEmpty<T> = readonly [T, ...T[]];

const failWith = <A>(
  code: DiagnosticCode,
  message: string,
  options: { readonly at?: string; readonly repair?: string } = {},
): Outcome<A> => fail(problem(diagnostic(code, message, options)));

const blank = (raw: string): boolean => raw.trim() === "";

export const title = (
  raw: string,
  message = "the canvas title must not be empty",
): Outcome<Title> => (blank(raw) ? failWith("canvas/empty", message) : succeed(raw as Title));

export const body = (raw: string, message = "the canvas body must not be empty"): Outcome<Body> =>
  blank(raw) ? failWith("canvas/empty", message) : succeed(raw as Body);

export const mermaid = (
  raw: string,
  message = "the Mermaid source must not be empty",
): Outcome<Mermaid> => (blank(raw) ? failWith("canvas/mermaid", message) : succeed(raw as Mermaid));

export const artifactId = (
  raw: string,
  message = "the id must be an artifact id that starts with `art_`",
): Outcome<ArtifactId> =>
  /^art_[A-Za-z0-9_-]+$/.test(raw) ? succeed(raw as ArtifactId) : failWith("canvas/id", message);

export const evidenceToken = (
  raw: string,
  message = `no evidence for token ${raw}; run \`diff\` again and use the token it returns`,
): Outcome<EvidenceToken> =>
  /^(pr|local)-[A-Za-z0-9_-]+$/.test(raw)
    ? succeed(raw as EvidenceToken)
    : failWith("canvas/evidence-invalid", message);

const REF_SEGMENT = /^[A-Za-z0-9._-]+$/;

export const ref = (raw: string, message = `"${raw}" is not an allowlisted ref`): Outcome<Ref> => {
  const segments = raw.split("/");
  const valid =
    raw !== "" &&
    segments.length > 0 &&
    segments.every(
      (one) =>
        one !== "" && REF_SEGMENT.test(one) && !one.startsWith("-") && one !== "." && one !== "..",
    );
  return valid ? succeed(raw as Ref) : failWith("diff/ref", message);
};

export const prNumber = (
  raw: number,
  message = `not a pull request number: ${raw}`,
): Outcome<PrNumber> =>
  Number.isInteger(raw) && raw >= 1 ? succeed(raw as PrNumber) : failWith("diff/target", message);

export const relativePath = (
  raw: string,
  message = `"${raw}", which must be a relative path inside the project`,
): Outcome<RelativePath> => {
  const clean = raw.trim().replace(/^\.\//, "");
  return clean === "" || clean.startsWith("/") || clean.includes("..")
    ? failWith("canvas/citation-missing", message)
    : succeed(clean as RelativePath);
};

export const lineNumber = (
  raw: number,
  message = `${raw} is not a positive line number`,
): Outcome<LineNumber> =>
  Number.isInteger(raw) && raw >= 1
    ? succeed(raw as LineNumber)
    : failWith("canvas/citation-line", message);

export const sectionKey = (
  raw: string,
  message = `section key "${raw}" must contain lowercase letters, digits, and dashes`,
): Outcome<SectionKey> =>
  /^[a-z0-9][a-z0-9-]*$/.test(raw)
    ? succeed(raw as SectionKey)
    : failWith("canvas/board-key", message);

export const nonEmpty = <T>(
  items: ReadonlyArray<T>,
  message: string,
  code: DiagnosticCode = "canvas/empty",
): Outcome<NonEmpty<T>> => {
  const [first, ...rest] = items;
  return first === undefined ? failWith(code, message) : succeed([first, ...rest] as NonEmpty<T>);
};

// ---------------------------------------------------------------------------
// Wire schemas
// ---------------------------------------------------------------------------

const PullRequestSubjectSchema = Schema.Struct({
  kind: Schema.Literals(["pull-request"]),
  number: Schema.Number,
  repository: Schema.String,
  url: Schema.String,
  title: Schema.String,
  author: Schema.String,
  state: Schema.Literals(["open", "closed", "merged"]),
  headSha: Schema.String,
  baseRef: Schema.String,
  headRef: Schema.String,
  additions: Schema.Number,
  deletions: Schema.Number,
  changedFiles: Schema.Number,
  isDraft: Schema.Boolean,
  body: Schema.String,
});
export type PullRequestSubject = Schema.Schema.Type<typeof PullRequestSubjectSchema>;

const LocalDiffSubjectSchema = Schema.Struct({
  kind: Schema.Literals(["local-diff"]),
  base: Schema.String,
  head: Schema.String,
  headSha: Schema.String,
});
export type LocalDiffSubject = Schema.Schema.Type<typeof LocalDiffSubjectSchema>;

export const Subject = Schema.Union([PullRequestSubjectSchema, LocalDiffSubjectSchema]);
export type Subject = Schema.Schema.Type<typeof Subject>;

export const Totals = Schema.Struct({
  files: Schema.Number,
  additions: Schema.Number,
  deletions: Schema.Number,
});
export type Totals = Schema.Schema.Type<typeof Totals>;

export const Cross = Schema.Union([
  Schema.Struct({ kind: Schema.Literals(["matched"]), parsed: Totals, reported: Totals }),
  Schema.Struct({
    kind: Schema.Literals(["mismatched"]),
    parsed: Totals,
    reported: Totals,
    why: Schema.String,
  }),
  Schema.Struct({ kind: Schema.Literals(["no-oracle"]), parsed: Totals, why: Schema.String }),
]);
export type Cross = Schema.Schema.Type<typeof Cross>;

export const FileRow = Schema.Union([
  Schema.Struct({
    status: Schema.Literals(["read"]),
    index: Schema.Number,
    path: Schema.String,
    additions: Schema.Number,
    deletions: Schema.Number,
    rows: Schema.String,
  }),
  Schema.Struct({
    status: Schema.Literals(["unreadable"]),
    index: Schema.Number,
    path: Schema.String,
    reason: Schema.String,
    rows: Schema.String,
  }),
]);
export type FileRow = Schema.Schema.Type<typeof FileRow>;

export const Group = Schema.Struct({
  heading: Schema.String,
  note: Schema.optionalKey(Schema.String),
  paths: Schema.Array(Schema.String),
});
export type Group = Schema.Schema.Type<typeof Group>;

export const Location = Schema.Struct({
  path: Schema.String,
  side: Schema.Literals(["base", "head"]),
  line: Schema.Number,
});
export type Location = Schema.Schema.Type<typeof Location>;

export const Point = Schema.Union([
  Schema.Struct({
    kind: Schema.Literals(["requirement"]),
    text: Schema.String,
    source: Schema.String,
    at: Location,
    note: Schema.optionalKey(Schema.String),
  }),
  Schema.Struct({
    kind: Schema.Literals(["change"]),
    text: Schema.String,
    at: Location,
    note: Schema.optionalKey(Schema.String),
  }),
  Schema.Struct({
    kind: Schema.Literals(["question"]),
    text: Schema.String,
    at: Location,
    note: Schema.optionalKey(Schema.String),
  }),
]);
export type Point = Schema.Schema.Type<typeof Point>;

export const Review = Schema.Struct({
  summary: Schema.String,
  groups: Schema.Array(Group),
  points: Schema.Array(Point),
  unknowns: Schema.optionalKey(Schema.Array(Schema.String)),
});
export type Review = Schema.Schema.Type<typeof Review>;

export const Citation = Schema.Struct({
  path: Schema.String,
  line: Schema.optionalKey(Schema.Number),
  symbol: Schema.optionalKey(Schema.String),
});
export type Citation = Schema.Schema.Type<typeof Citation>;

export const KpiCard = Schema.Struct({
  label: Schema.String,
  value: Schema.String,
  delta: Schema.optionalKey(Schema.String),
  tone: Schema.optionalKey(Schema.Literals(["neutral", "good", "warn", "bad"])),
});
export type KpiCard = Schema.Schema.Type<typeof KpiCard>;

export const ChartDatum = Schema.Struct({
  label: Schema.String,
  value: Schema.Number,
});
export type ChartDatum = Schema.Schema.Type<typeof ChartDatum>;

export const EvidenceSource = Schema.Union([
  Schema.Struct({ kind: Schema.Literals(["brain"]) }),
  Schema.Struct({ kind: Schema.Literals(["goal"]) }),
  Schema.Struct({
    kind: Schema.Literals(["ripwire"]),
    report: Schema.Literals(["hotspots"]),
    limit: Schema.optionalKey(Schema.Number),
  }),
  Schema.Struct({
    kind: Schema.Literals(["ripwire"]),
    report: Schema.Literals(["impact"]),
    target: Schema.String,
    limit: Schema.optionalKey(Schema.Number),
  }),
  Schema.Struct({
    kind: Schema.Literals(["ripwire"]),
    report: Schema.Literals(["delta"]),
    limit: Schema.optionalKey(Schema.Number),
  }),
]);
export type EvidenceSource = Schema.Schema.Type<typeof EvidenceSource>;

export const KpiSection = Schema.Struct({
  key: Schema.optionalKey(Schema.String),
  kind: Schema.Literals(["kpi"]),
  heading: Schema.String,
  items: Schema.Array(KpiCard),
});
export type KpiSection = Schema.Schema.Type<typeof KpiSection>;

export const ChartSection = Schema.Struct({
  key: Schema.optionalKey(Schema.String),
  kind: Schema.Literals(["chart"]),
  heading: Schema.String,
  chart: Schema.Literals(["bar", "horizontal-bar", "line"]),
  unit: Schema.optionalKey(Schema.String),
  note: Schema.optionalKey(Schema.String),
  data: Schema.Array(ChartDatum),
});
export type ChartSection = Schema.Schema.Type<typeof ChartSection>;

export const TableSection = Schema.Struct({
  key: Schema.optionalKey(Schema.String),
  kind: Schema.Literals(["table"]),
  heading: Schema.String,
  note: Schema.optionalKey(Schema.String),
  columns: Schema.Array(Schema.String),
  rows: Schema.Array(Schema.Array(Schema.String)),
});
export type TableSection = Schema.Schema.Type<typeof TableSection>;

export const DiagramSection = Schema.Struct({
  key: Schema.optionalKey(Schema.String),
  kind: Schema.Literals(["diagram"]),
  heading: Schema.String,
  mermaid: Schema.String,
  caption: Schema.optionalKey(Schema.String),
});
export type DiagramSection = Schema.Schema.Type<typeof DiagramSection>;

export const CodeSection = Schema.Struct({
  key: Schema.optionalKey(Schema.String),
  kind: Schema.Literals(["code"]),
  heading: Schema.String,
  language: Schema.optionalKey(Schema.String),
  code: Schema.String,
  at: Schema.optionalKey(Citation),
});
export type CodeSection = Schema.Schema.Type<typeof CodeSection>;

export const CalloutSection = Schema.Struct({
  key: Schema.optionalKey(Schema.String),
  kind: Schema.Literals(["callout"]),
  heading: Schema.String,
  tone: Schema.optionalKey(Schema.Literals(["info", "decision", "risk", "question"])),
  markdown: Schema.String,
  at: Schema.optionalKey(Citation),
});
export type CalloutSection = Schema.Schema.Type<typeof CalloutSection>;

export const EvidenceSection = Schema.Struct({
  key: Schema.optionalKey(Schema.String),
  kind: Schema.Literals(["evidence"]),
  heading: Schema.String,
  source: EvidenceSource,
  note: Schema.optionalKey(Schema.String),
});
export type EvidenceSection = Schema.Schema.Type<typeof EvidenceSection>;

export const BoardSection = Schema.Union([
  KpiSection,
  ChartSection,
  TableSection,
  DiagramSection,
  CodeSection,
  CalloutSection,
  EvidenceSection,
]);
export type BoardSection = Schema.Schema.Type<typeof BoardSection>;

export const PageContent = Schema.Struct({
  kind: Schema.Literals(["page"]),
  title: Schema.String,
  html: Schema.String,
});
export type PageContent = Schema.Schema.Type<typeof PageContent>;

export const ReportContent = Schema.Struct({
  kind: Schema.Literals(["report"]),
  title: Schema.String,
  markdown: Schema.String,
});
export type ReportContent = Schema.Schema.Type<typeof ReportContent>;

export const DiagramContent = Schema.Struct({
  kind: Schema.Literals(["diagram"]),
  title: Schema.String,
  takeaway: Schema.String,
  mermaid: Schema.String,
  caption: Schema.optionalKey(Schema.String),
});
export type DiagramContent = Schema.Schema.Type<typeof DiagramContent>;

export const PrContent = Schema.Struct({
  kind: Schema.Literals(["pr"]),
  token: Schema.String,
  review: Review,
});
export type PrContent = Schema.Schema.Type<typeof PrContent>;

export const BoardContent = Schema.Struct({
  kind: Schema.Literals(["board"]),
  title: Schema.String,
  summary: Schema.optionalKey(Schema.String),
  sections: Schema.Array(BoardSection),
});
export type BoardContent = Schema.Schema.Type<typeof BoardContent>;

export const BrainContent = Schema.Struct({
  kind: Schema.Literals(["brain"]),
  focus: Schema.optionalKey(Schema.String),
});
export type BrainContent = Schema.Schema.Type<typeof BrainContent>;

export const SessionContent = Schema.Struct({
  kind: Schema.Literals(["session"]),
  sessionID: Schema.optionalKey(Schema.String).annotate({
    description:
      "Session ID (ses_...) to visualize as a DAG. Defaults to the current calling session.",
  }),
  includeChildren: Schema.optionalKey(Schema.Boolean).annotate({
    description: "Include child subagent sessions as collapsible subgraph lanes. Default true.",
  }),
});
export type SessionContent = Schema.Schema.Type<typeof SessionContent>;

export const NocturnaContent = Schema.Struct({
  kind: Schema.Literals(["nocturna"]),
  days: Schema.optionalKey(
    Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 90 })),
  ).annotate({
    description: "Rolling lookback window in days (1..90). Default 7.",
  }),
  limit: Schema.optionalKey(
    Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 100 })),
  ).annotate({
    description: "Maximum sessions to digest in this batch (1..100). Default 25.",
  }),
  includeAnalyzed: Schema.optionalKey(Schema.Boolean).annotate({
    description: "Include sessions already watermarked in Nocturna storage. Default false.",
  }),
});
export type NocturnaContent = Schema.Schema.Type<typeof NocturnaContent>;

// ---------------------------------------------------------------------------
// Typed layouts: seven block vocabularies rendered by code
// ---------------------------------------------------------------------------

export const LayoutTone = Schema.Literals([
  "neutral",
  "warn",
  "bad",
  "good",
  "measure",
  "cause",
  "action",
  "diff",
  "question",
  "source",
]);
export type LayoutTone = Schema.Schema.Type<typeof LayoutTone>;

export const MapTone = Schema.Literals(["ui", "agent", "policy", "tool", "trace", "external"]);
export type MapTone = Schema.Schema.Type<typeof MapTone>;

export const MetaItem = Schema.Struct({ label: Schema.String, value: Schema.String });
export type MetaItem = Schema.Schema.Type<typeof MetaItem>;

const Effort = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 5 }));
const Percent = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 100 }));

export const ProseBlock = Schema.Struct({
  kind: Schema.Literals(["prose"]),
  heading: Schema.optionalKey(Schema.String),
  markdown: Schema.String,
  tone: Schema.optionalKey(LayoutTone),
});
export type ProseBlock = Schema.Schema.Type<typeof ProseBlock>;

export const PanelBlock = Schema.Struct({
  kind: Schema.Literals(["panel"]),
  heading: Schema.String,
  info: Schema.optionalKey(Schema.String),
  markdown: Schema.String,
  tone: Schema.optionalKey(LayoutTone),
});
export type PanelBlock = Schema.Schema.Type<typeof PanelBlock>;

export const TableBlock = Schema.Struct({
  kind: Schema.Literals(["table"]),
  heading: Schema.String,
  note: Schema.optionalKey(Schema.String),
  columns: Schema.Array(Schema.String),
  rows: Schema.Array(Schema.Array(Schema.String)),
  tone: Schema.optionalKey(LayoutTone),
});
export type TableBlock = Schema.Schema.Type<typeof TableBlock>;

export const ChecksBlock = Schema.Struct({
  kind: Schema.Literals(["checks"]),
  heading: Schema.String,
  items: Schema.Array(
    Schema.Struct({ text: Schema.String, detail: Schema.optionalKey(Schema.String) }),
  ),
  tone: Schema.optionalKey(LayoutTone),
});
export type ChecksBlock = Schema.Schema.Type<typeof ChecksBlock>;

export const TimelineBlock = Schema.Struct({
  kind: Schema.Literals(["timeline"]),
  heading: Schema.String,
  items: Schema.Array(Schema.Struct({ title: Schema.String, text: Schema.String })),
  tone: Schema.optionalKey(LayoutTone),
});
export type TimelineBlock = Schema.Schema.Type<typeof TimelineBlock>;

export const SourceItem = Schema.Struct({
  label: Schema.String,
  href: Schema.optionalKey(Schema.String),
  path: Schema.optionalKey(Schema.String),
  commit: Schema.optionalKey(Schema.String),
});
export type SourceItem = Schema.Schema.Type<typeof SourceItem>;

export const SourcesBlock = Schema.Struct({
  kind: Schema.Literals(["sources"]),
  heading: Schema.String,
  items: Schema.Array(SourceItem),
});
export type SourcesBlock = Schema.Schema.Type<typeof SourcesBlock>;

export const MetricsBlock = Schema.Struct({
  kind: Schema.Literals(["metrics"]),
  heading: Schema.optionalKey(Schema.String),
  items: Schema.Array(
    Schema.Struct({
      label: Schema.String,
      value: Schema.String,
      delta: Schema.optionalKey(Schema.String),
    }),
  ),
  tone: Schema.optionalKey(LayoutTone),
});
export type MetricsBlock = Schema.Schema.Type<typeof MetricsBlock>;

export const ChartBlock = Schema.Struct({
  kind: Schema.Literals(["chart"]),
  heading: Schema.String,
  unit: Schema.optionalKey(Schema.String),
  items: Schema.Array(
    Schema.Struct({ label: Schema.String, before: Schema.Number, after: Schema.Number }),
  ),
  tone: Schema.optionalKey(LayoutTone),
});
export type ChartBlock = Schema.Schema.Type<typeof ChartBlock>;

export const DiffBlock = Schema.Struct({
  kind: Schema.Literals(["diff"]),
  heading: Schema.optionalKey(Schema.String),
  path: Schema.String,
  lines: Schema.Array(
    Schema.Struct({
      kind: Schema.Literals(["add", "del", "context"]),
      text: Schema.String,
    }),
  ),
});
export type DiffBlock = Schema.Schema.Type<typeof DiffBlock>;

export const OptionsBlock = Schema.Struct({
  kind: Schema.Literals(["options"]),
  heading: Schema.String,
  items: Schema.Array(
    Schema.Struct({
      name: Schema.String,
      badge: Schema.optionalKey(Schema.String),
      summary: Schema.String,
      effort: Schema.optionalKey(Effort),
      pros: Schema.optionalKey(Schema.Array(Schema.String)),
      cons: Schema.optionalKey(Schema.Array(Schema.String)),
      source: Schema.optionalKey(Schema.String),
      bestFor: Schema.optionalKey(Schema.String),
    }),
  ),
});
export type OptionsBlock = Schema.Schema.Type<typeof OptionsBlock>;

export const MatrixCell = Schema.Union([
  Schema.Struct({
    kind: Schema.Literals(["fact"]),
    text: Schema.String,
    note: Schema.optionalKey(Schema.String),
  }),
  Schema.Struct({
    kind: Schema.Literals(["effort"]),
    level: Effort,
    note: Schema.optionalKey(Schema.String),
  }),
]);
export type MatrixCell = Schema.Schema.Type<typeof MatrixCell>;

export const MatrixBlock = Schema.Struct({
  kind: Schema.Literals(["matrix"]),
  heading: Schema.String,
  note: Schema.optionalKey(Schema.String),
  options: Schema.Array(Schema.String),
  rows: Schema.Array(Schema.Struct({ criterion: Schema.String, cells: Schema.Array(MatrixCell) })),
  tone: Schema.optionalKey(LayoutTone),
});
export type MatrixBlock = Schema.Schema.Type<typeof MatrixBlock>;

export const ScopeBlock = Schema.Struct({
  kind: Schema.Literals(["scope"]),
  heading: Schema.optionalKey(Schema.String),
  text: Schema.String,
});
export type ScopeBlock = Schema.Schema.Type<typeof ScopeBlock>;

export const GanttBlock = Schema.Struct({
  kind: Schema.Literals(["gantt"]),
  heading: Schema.optionalKey(Schema.String),
  weeks: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 12 }))),
  rows: Schema.Array(
    Schema.Struct({
      label: Schema.String,
      start: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 12 })),
      end: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 12 })),
      tone: Schema.optionalKey(LayoutTone),
    }),
  ),
  gates: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({
        week: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 12 })),
        label: Schema.String,
      }),
    ),
  ),
  note: Schema.optionalKey(Schema.String),
});
export type GanttBlock = Schema.Schema.Type<typeof GanttBlock>;

export const PhasesBlock = Schema.Struct({
  kind: Schema.Literals(["phases"]),
  heading: Schema.optionalKey(Schema.String),
  items: Schema.Array(
    Schema.Struct({
      name: Schema.String,
      window: Schema.String,
      goal: Schema.String,
      deliverables: Schema.Array(Schema.String),
      exit: Schema.String,
      tone: Schema.optionalKey(LayoutTone),
    }),
  ),
});
export type PhasesBlock = Schema.Schema.Type<typeof PhasesBlock>;

export const MeasureTableBlock = Schema.Struct({
  kind: Schema.Literals(["measure-table"]),
  heading: Schema.String,
  rows: Schema.Array(
    Schema.Struct({ signal: Schema.String, rule: Schema.String, target: Schema.String }),
  ),
  tone: Schema.optionalKey(LayoutTone),
});
export type MeasureTableBlock = Schema.Schema.Type<typeof MeasureTableBlock>;

export const GateBlock = Schema.Struct({
  kind: Schema.Literals(["gate"]),
  heading: Schema.optionalKey(Schema.String),
  badge: Schema.String,
  when: Schema.String,
  date: Schema.String,
  time: Schema.String,
  title: Schema.String,
  description: Schema.String,
  thresholds: Schema.Array(Schema.String),
  owner: Schema.String,
});
export type GateBlock = Schema.Schema.Type<typeof GateBlock>;

export const KpiBlock = Schema.Struct({
  kind: Schema.Literals(["kpis"]),
  items: Schema.Array(
    Schema.Struct({
      label: Schema.String,
      value: Schema.String,
      delta: Schema.optionalKey(Schema.String),
      tone: Schema.optionalKey(LayoutTone),
      spark: Schema.optionalKey(Schema.Array(Schema.Number)),
    }),
  ),
});
export type KpiBlock = Schema.Schema.Type<typeof KpiBlock>;

export const LineChartBlock = Schema.Struct({
  kind: Schema.Literals(["line-chart"]),
  heading: Schema.String,
  unit: Schema.optionalKey(Schema.String),
  items: Schema.Array(Schema.Struct({ label: Schema.String, value: Schema.Number })),
  target: Schema.optionalKey(Schema.Number),
  marker: Schema.optionalKey(Schema.String),
  tone: Schema.optionalKey(LayoutTone),
});
export type LineChartBlock = Schema.Schema.Type<typeof LineChartBlock>;

export const HealthBlock = Schema.Struct({
  kind: Schema.Literals(["health"]),
  heading: Schema.String,
  items: Schema.Array(
    Schema.Struct({
      name: Schema.String,
      metric: Schema.String,
      state: Schema.Literals(["good", "watch"]),
      label: Schema.optionalKey(Schema.String),
    }),
  ),
  tone: Schema.optionalKey(LayoutTone),
});
export type HealthBlock = Schema.Schema.Type<typeof HealthBlock>;

export const DashTableBlock = Schema.Struct({
  kind: Schema.Literals(["dash-table"]),
  heading: Schema.String,
  rows: Schema.Array(
    Schema.Struct({
      endpoint: Schema.String,
      req: Schema.String,
      p99: Schema.String,
      err: Schema.String,
      trend: Schema.String,
      trendTone: Schema.Literals(["good", "watch"]),
    }),
  ),
  tone: Schema.optionalKey(LayoutTone),
});
export type DashTableBlock = Schema.Schema.Type<typeof DashTableBlock>;

export const RecentBlock = Schema.Struct({
  kind: Schema.Literals(["recent"]),
  heading: Schema.String,
  items: Schema.Array(
    Schema.Struct({
      time: Schema.String,
      title: Schema.String,
      text: Schema.String,
      pr: Schema.optionalKey(Schema.String),
      href: Schema.optionalKey(Schema.String),
    }),
  ),
  tone: Schema.optionalKey(LayoutTone),
});
export type RecentBlock = Schema.Schema.Type<typeof RecentBlock>;

export const CapacityBlock = Schema.Struct({
  kind: Schema.Literals(["capacity"]),
  heading: Schema.String,
  items: Schema.Array(
    Schema.Struct({
      label: Schema.String,
      value: Schema.String,
      percent: Percent,
      meter: Schema.Literals(["cpu", "db", "queue"]),
    }),
  ),
  note: Schema.optionalKey(Schema.String),
  tone: Schema.optionalKey(LayoutTone),
});
export type CapacityBlock = Schema.Schema.Type<typeof CapacityBlock>;

export const AlertsBlock = Schema.Struct({
  kind: Schema.Literals(["alerts"]),
  heading: Schema.String,
  items: Schema.Array(
    Schema.Struct({
      title: Schema.String,
      meta: Schema.String,
      state: Schema.Literals(["watch", "resolved"]),
    }),
  ),
  tone: Schema.optionalKey(LayoutTone),
});
export type AlertsBlock = Schema.Schema.Type<typeof AlertsBlock>;

export const EvidenceCard = Schema.Union([
  Schema.Struct({
    kind: Schema.Literals(["code"]),
    file: Schema.String,
    status: Schema.Literals(["new", "modified", "pass"]),
    code: Schema.String,
    language: Schema.optionalKey(Schema.String),
  }),
  Schema.Struct({
    kind: Schema.Literals(["diff"]),
    file: Schema.String,
    status: Schema.Literals(["new", "modified", "pass"]),
    lines: Schema.Array(
      Schema.Struct({
        kind: Schema.Literals(["add", "del", "context"]),
        text: Schema.String,
      }),
    ),
  }),
  Schema.Struct({
    kind: Schema.Literals(["trace"]),
    file: Schema.String,
    status: Schema.Literals(["new", "modified", "pass"]),
    rows: Schema.Array(
      Schema.Struct({
        label: Schema.String,
        ms: Schema.String,
        kind: Schema.Literals(["root", "wait", "blocked", "step"]),
        note: Schema.optionalKey(Schema.String),
      }),
    ),
  }),
  Schema.Struct({
    kind: Schema.Literals(["tests"]),
    file: Schema.String,
    status: Schema.Literals(["new", "modified", "pass"]),
    lines: Schema.Array(Schema.Struct({ text: Schema.String, pass: Schema.Boolean })),
  }),
]);
export type EvidenceCard = Schema.Schema.Type<typeof EvidenceCard>;

export const StepsBlock = Schema.Struct({
  kind: Schema.Literals(["steps"]),
  heading: Schema.optionalKey(Schema.String),
  items: Schema.Array(
    Schema.Struct({
      title: Schema.String,
      text: Schema.String,
      chips: Schema.optionalKey(Schema.Array(Schema.String)),
      evidence: EvidenceCard,
    }),
  ),
  tone: Schema.optionalKey(LayoutTone),
});
export type StepsBlock = Schema.Schema.Type<typeof StepsBlock>;

export const CheckFactsBlock = Schema.Struct({
  kind: Schema.Literals(["check-facts"]),
  heading: Schema.String,
  items: Schema.Array(
    Schema.Struct({
      text: Schema.String,
      detail: Schema.optionalKey(Schema.String),
      command: Schema.optionalKey(Schema.String),
      result: Schema.optionalKey(Schema.String),
      source: Schema.optionalKey(Schema.String),
    }),
  ),
  tone: Schema.optionalKey(LayoutTone),
});
export type CheckFactsBlock = Schema.Schema.Type<typeof CheckFactsBlock>;

export const AnnotationsBlock = Schema.Struct({
  kind: Schema.Literals(["annotations"]),
  heading: Schema.String,
  files: Schema.Array(
    Schema.Struct({
      path: Schema.String,
      status: Schema.Literals(["new", "modified"]),
      lines: Schema.Array(
        Schema.Struct({
          kind: Schema.Literals(["add", "del", "context"]),
          text: Schema.String,
          note: Schema.optionalKey(Schema.Struct({ label: Schema.String, text: Schema.String })),
        }),
      ),
    }),
  ),
  tone: Schema.optionalKey(LayoutTone),
});
export type AnnotationsBlock = Schema.Schema.Type<typeof AnnotationsBlock>;

export const TriggersBlock = Schema.Struct({
  kind: Schema.Literals(["triggers"]),
  heading: Schema.String,
  items: Schema.Array(Schema.String),
  note: Schema.optionalKey(Schema.String),
  tone: Schema.optionalKey(LayoutTone),
});
export type TriggersBlock = Schema.Schema.Type<typeof TriggersBlock>;

export const FactsBlock = Schema.Struct({
  kind: Schema.Literals(["facts"]),
  heading: Schema.String,
  items: Schema.Array(Schema.Struct({ label: Schema.String, value: Schema.String })),
  tone: Schema.optionalKey(LayoutTone),
});
export type FactsBlock = Schema.Schema.Type<typeof FactsBlock>;

export const RollbackBlock = Schema.Struct({
  kind: Schema.Literals(["rollback"]),
  heading: Schema.String,
  items: Schema.Array(
    Schema.Struct({
      title: Schema.String,
      text: Schema.String,
      warning: Schema.optionalKey(Schema.String),
      command: Schema.optionalKey(Schema.Struct({ label: Schema.String, code: Schema.String })),
      verify: Schema.optionalKey(Schema.String),
    }),
  ),
  tone: Schema.optionalKey(LayoutTone),
});
export type RollbackBlock = Schema.Schema.Type<typeof RollbackBlock>;

export const VerifyTableBlock = Schema.Struct({
  kind: Schema.Literals(["verify-table"]),
  heading: Schema.String,
  rows: Schema.Array(
    Schema.Struct({ signal: Schema.String, target: Schema.String, window: Schema.String }),
  ),
  tone: Schema.optionalKey(LayoutTone),
});
export type VerifyTableBlock = Schema.Schema.Type<typeof VerifyTableBlock>;

export const EscalationBlock = Schema.Struct({
  kind: Schema.Literals(["escalation"]),
  heading: Schema.String,
  items: Schema.Array(
    Schema.Struct({ time: Schema.String, target: Schema.String, text: Schema.String }),
  ),
  tone: Schema.optionalKey(LayoutTone),
});
export type EscalationBlock = Schema.Schema.Type<typeof EscalationBlock>;

export const TicketsBlock = Schema.Struct({
  kind: Schema.Literals(["tickets"]),
  heading: Schema.String,
  items: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      title: Schema.String,
      text: Schema.String,
      state: Schema.optionalKey(Schema.String),
    }),
  ),
  tone: Schema.optionalKey(LayoutTone),
});
export type TicketsBlock = Schema.Schema.Type<typeof TicketsBlock>;

export const MapNode = Schema.Struct({
  title: Schema.String,
  subtitle: Schema.optionalKey(Schema.String),
  icon: Schema.optionalKey(Schema.String),
  tone: Schema.optionalKey(MapTone),
});
export type MapNode = Schema.Schema.Type<typeof MapNode>;

export const MapBlock = Schema.Struct({
  kind: Schema.Literals(["map"]),
  phases: Schema.optionalKey(
    Schema.Array(Schema.Struct({ label: Schema.String, tone: Schema.optionalKey(MapTone) })),
  ),
  blocks: Schema.Array(
    Schema.Struct({
      label: Schema.String,
      tone: Schema.optionalKey(MapTone),
      dashed: Schema.optionalKey(Schema.Boolean),
      nodes: Schema.optionalKey(Schema.Array(MapNode)),
      subblocks: Schema.optionalKey(
        Schema.Array(Schema.Struct({ label: Schema.String, nodes: Schema.Array(MapNode) })),
      ),
    }),
  ),
  edges: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({
        from: Schema.String,
        to: Schema.String,
        label: Schema.optionalKey(Schema.String),
        tone: Schema.optionalKey(MapTone),
        dashed: Schema.optionalKey(Schema.Boolean),
      }),
    ),
  ),
  legend: Schema.optionalKey(Schema.Array(Schema.Struct({ label: Schema.String, tone: MapTone }))),
});
export type MapBlock = Schema.Schema.Type<typeof MapBlock>;

const SharedBlocks = Schema.Union([
  ProseBlock,
  PanelBlock,
  TableBlock,
  ChecksBlock,
  TimelineBlock,
  SourcesBlock,
  MetricsBlock,
  ChartBlock,
  DiffBlock,
]);
export type SharedBlock = Schema.Schema.Type<typeof SharedBlocks>;

export const ComparisonBlock = Schema.Union([OptionsBlock, MatrixBlock, SharedBlocks]);
export type ComparisonBlock = Schema.Schema.Type<typeof ComparisonBlock>;
export const ExplainerBlock = Schema.Union([ScopeBlock, SharedBlocks]);
export type ExplainerBlock = Schema.Schema.Type<typeof ExplainerBlock>;
export const PrStoryBlock = Schema.Union([
  StepsBlock,
  CheckFactsBlock,
  AnnotationsBlock,
  SharedBlocks,
]);
export type PrStoryBlock = Schema.Schema.Type<typeof PrStoryBlock>;
export const PlanBlock = Schema.Union([
  GanttBlock,
  PhasesBlock,
  MeasureTableBlock,
  GateBlock,
  SharedBlocks,
]);
export type PlanBlock = Schema.Schema.Type<typeof PlanBlock>;
export const DashboardBlock = Schema.Union([
  KpiBlock,
  LineChartBlock,
  HealthBlock,
  DashTableBlock,
  RecentBlock,
  CapacityBlock,
  AlertsBlock,
  SharedBlocks,
]);
export type DashboardBlock = Schema.Schema.Type<typeof DashboardBlock>;
export const RunbookBlock = Schema.Union([
  TriggersBlock,
  FactsBlock,
  RollbackBlock,
  VerifyTableBlock,
  EscalationBlock,
  TicketsBlock,
  SharedBlocks,
]);
export type RunbookBlock = Schema.Schema.Type<typeof RunbookBlock>;
export const MapLayoutBlock = Schema.Union([MapBlock, SharedBlocks]);
export type MapLayoutBlock = Schema.Schema.Type<typeof MapLayoutBlock>;

const layoutBase = {
  kind: Schema.Literals(["layout"]),
  title: Schema.String,
  lead: Schema.optionalKey(Schema.String),
  meta: Schema.optionalKey(Schema.Array(MetaItem)),
};

export const ComparisonLayoutContent = Schema.Struct({
  ...layoutBase,
  layout: Schema.Literals(["comparison"]),
  blocks: Schema.Array(ComparisonBlock),
});
export type ComparisonLayoutContent = Schema.Schema.Type<typeof ComparisonLayoutContent>;

export const ExplainerLayoutContent = Schema.Struct({
  ...layoutBase,
  layout: Schema.Literals(["explainer"]),
  blocks: Schema.Array(ExplainerBlock),
});
export type ExplainerLayoutContent = Schema.Schema.Type<typeof ExplainerLayoutContent>;

export const PrStoryLayoutContent = Schema.Struct({
  ...layoutBase,
  layout: Schema.Literals(["pr-story"]),
  blocks: Schema.Array(PrStoryBlock),
});
export type PrStoryLayoutContent = Schema.Schema.Type<typeof PrStoryLayoutContent>;

export const PlanLayoutContent = Schema.Struct({
  ...layoutBase,
  layout: Schema.Literals(["plan"]),
  blocks: Schema.Array(PlanBlock),
});
export type PlanLayoutContent = Schema.Schema.Type<typeof PlanLayoutContent>;

export const DashboardLayoutContent = Schema.Struct({
  ...layoutBase,
  layout: Schema.Literals(["dashboard"]),
  blocks: Schema.Array(DashboardBlock),
});
export type DashboardLayoutContent = Schema.Schema.Type<typeof DashboardLayoutContent>;

export const RunbookLayoutContent = Schema.Struct({
  ...layoutBase,
  layout: Schema.Literals(["runbook"]),
  blocks: Schema.Array(RunbookBlock),
});
export type RunbookLayoutContent = Schema.Schema.Type<typeof RunbookLayoutContent>;

export const MapLayoutContent = Schema.Struct({
  ...layoutBase,
  layout: Schema.Literals(["map"]),
  blocks: Schema.Array(MapLayoutBlock),
});
export type MapLayoutContent = Schema.Schema.Type<typeof MapLayoutContent>;

export const LayoutContent = Schema.Union([
  ComparisonLayoutContent,
  ExplainerLayoutContent,
  PrStoryLayoutContent,
  PlanLayoutContent,
  DashboardLayoutContent,
  RunbookLayoutContent,
  MapLayoutContent,
]);
export type LayoutContent = Schema.Schema.Type<typeof LayoutContent>;

export type LayoutId = LayoutContent["layout"];

export const StoredContent = Schema.Union([
  PageContent,
  ReportContent,
  DiagramContent,
  PrContent,
  BoardContent,
  LayoutContent,
]);
export type StoredContent = Schema.Schema.Type<typeof StoredContent>;

export const RenderableContent = Schema.Union([StoredContent, BrainContent, SessionContent]);
export type RenderableContent = Schema.Schema.Type<typeof RenderableContent>;

export const Content = Schema.Union([RenderableContent, NocturnaContent]);
export type Content = Schema.Schema.Type<typeof Content>;

// ---------------------------------------------------------------------------
// Actions and kind-indexed patch plans
// ---------------------------------------------------------------------------

export const DiffTarget = Schema.Union([
  Schema.Struct({ kind: Schema.Literals(["pull-request"]), number: Schema.Number }),
  Schema.Struct({ kind: Schema.Literals(["url"]), url: Schema.String }),
  Schema.Struct({ kind: Schema.Literals(["local"]), base: Schema.String, head: Schema.String }),
]);
export type DiffTarget = Schema.Schema.Type<typeof DiffTarget>;

export const DiffInput = Schema.Struct({
  action: Schema.Literals(["diff"]),
  target: DiffTarget,
});
export type DiffInput = Schema.Schema.Type<typeof DiffInput>;

export const PublishInput = Schema.Struct({
  action: Schema.Literals(["publish"]),
  content: Content,
});
export type PublishInput = Schema.Schema.Type<typeof PublishInput>;

export const UpdateInput = Schema.Struct({
  action: Schema.Literals(["update"]),
  id: Schema.String,
  content: Content,
});
export type UpdateInput = Schema.Schema.Type<typeof UpdateInput>;

export const SetTitleOp = Schema.Struct({
  op: Schema.Literals(["set-title"]),
  title: Schema.String,
});
export type SetTitleOp = Schema.Schema.Type<typeof SetTitleOp>;

export const SetSummaryOp = Schema.Struct({
  op: Schema.Literals(["set-summary"]),
  summary: Schema.String,
});
export type SetSummaryOp = Schema.Schema.Type<typeof SetSummaryOp>;

export const ReplaceSectionOp = Schema.Struct({
  op: Schema.Literals(["replace-section"]),
  heading: Schema.String,
  markdown: Schema.String,
});
export type ReplaceSectionOp = Schema.Schema.Type<typeof ReplaceSectionOp>;

export const AppendMarkdownOp = Schema.Struct({
  op: Schema.Literals(["append-markdown"]),
  markdown: Schema.String,
});
export type AppendMarkdownOp = Schema.Schema.Type<typeof AppendMarkdownOp>;

export const SetDiagramOp = Schema.Struct({
  op: Schema.Literals(["set-diagram"]),
  mermaid: Schema.String,
  takeaway: Schema.optionalKey(Schema.String),
  caption: Schema.optionalKey(Schema.String),
});
export type SetDiagramOp = Schema.Schema.Type<typeof SetDiagramOp>;

export const UpsertPointOp = Schema.Struct({
  op: Schema.Literals(["upsert-point"]),
  index: Schema.optionalKey(Schema.Number),
  point: Point,
});
export type UpsertPointOp = Schema.Schema.Type<typeof UpsertPointOp>;

export const RemovePointOp = Schema.Struct({
  op: Schema.Literals(["remove-point"]),
  index: Schema.Number,
});
export type RemovePointOp = Schema.Schema.Type<typeof RemovePointOp>;

export const UpsertGroupOp = Schema.Struct({
  op: Schema.Literals(["upsert-group"]),
  group: Group,
});
export type UpsertGroupOp = Schema.Schema.Type<typeof UpsertGroupOp>;

export const UpsertBoardSectionOp = Schema.Struct({
  op: Schema.Literals(["upsert-board-section"]),
  section: BoardSection,
});
export type UpsertBoardSectionOp = Schema.Schema.Type<typeof UpsertBoardSectionOp>;

export const RemoveBoardSectionOp = Schema.Struct({
  op: Schema.Literals(["remove-board-section"]),
  target: Schema.String,
});
export type RemoveBoardSectionOp = Schema.Schema.Type<typeof RemoveBoardSectionOp>;

export const ReportPatchOp = Schema.Union([SetTitleOp, ReplaceSectionOp, AppendMarkdownOp]);
export type ReportPatchOp = Schema.Schema.Type<typeof ReportPatchOp>;

export const DiagramPatchOp = Schema.Union([SetTitleOp, SetDiagramOp]);
export type DiagramPatchOp = Schema.Schema.Type<typeof DiagramPatchOp>;

export const BoardPatchOp = Schema.Union([
  SetTitleOp,
  SetSummaryOp,
  UpsertBoardSectionOp,
  RemoveBoardSectionOp,
]);
export type BoardPatchOp = Schema.Schema.Type<typeof BoardPatchOp>;

export const PrPatchOp = Schema.Union([SetSummaryOp, UpsertPointOp, RemovePointOp, UpsertGroupOp]);
export type PrPatchOp = Schema.Schema.Type<typeof PrPatchOp>;

export const PagePatchOp = SetTitleOp;
export type PagePatchOp = Schema.Schema.Type<typeof PagePatchOp>;

export const LayoutPatchOp = SetTitleOp;
export type LayoutPatchOp = Schema.Schema.Type<typeof LayoutPatchOp>;

export const PatchPlan = Schema.Union([
  Schema.Struct({ kind: Schema.Literals(["page"]), ops: Schema.Array(PagePatchOp) }),
  Schema.Struct({ kind: Schema.Literals(["report"]), ops: Schema.Array(ReportPatchOp) }),
  Schema.Struct({ kind: Schema.Literals(["diagram"]), ops: Schema.Array(DiagramPatchOp) }),
  Schema.Struct({ kind: Schema.Literals(["pr"]), ops: Schema.Array(PrPatchOp) }),
  Schema.Struct({ kind: Schema.Literals(["board"]), ops: Schema.Array(BoardPatchOp) }),
  Schema.Struct({ kind: Schema.Literals(["layout"]), ops: Schema.Array(LayoutPatchOp) }),
]);
export type PatchPlan = Schema.Schema.Type<typeof PatchPlan>;

export const PatchInput = Schema.Struct({
  action: Schema.Literals(["patch"]),
  id: Schema.String,
  patch: PatchPlan,
});
export type PatchInput = Schema.Schema.Type<typeof PatchInput>;

export const Input = Schema.Union([DiffInput, PublishInput, UpdateInput, PatchInput]);
export type Input = Schema.Schema.Type<typeof Input>;

// ---------------------------------------------------------------------------
// Output schemas
// ---------------------------------------------------------------------------

export const Published = Schema.Struct({
  status: Schema.Literals(["published"]),
  id: Schema.String,
  url: Schema.String,
  provider: Schema.String,
  title: Schema.String,
  bytes: Schema.Number,
  warnings: Schema.Array(Schema.String),
});
export type Published = Schema.Schema.Type<typeof Published>;

export const ReadOutput = Schema.Struct({
  status: Schema.Literals(["read"]),
  token: Schema.String,
  subject: Subject,
  totals: Totals,
  cross: Cross,
  files: Schema.Array(FileRow),
  warnings: Schema.Array(Schema.String),
});
export type ReadOutput = Schema.Schema.Type<typeof ReadOutput>;

export const DiagnosticSchema = Schema.Struct({
  code: Schema.String,
  message: Schema.String,
  at: Schema.optionalKey(
    Schema.Union([
      Schema.String,
      Schema.Struct({
        file: Schema.optionalKey(Schema.String),
        line: Schema.optionalKey(Schema.Number),
      }),
    ]),
  ),
  repair: Schema.optionalKey(Schema.String),
});

export const Refused = Schema.Struct({
  status: Schema.Literals(["refused"]),
  problem: Schema.String,
  diagnostics: Schema.NonEmptyArray(DiagnosticSchema),
});
export type Refused = Schema.Schema.Type<typeof Refused>;

export const Output = Schema.Union([Published, ReadOutput, Refused]);
export type Output = Schema.Schema.Type<typeof Output>;

/** Build the wire refusal from a Problem; `problem` is the first sentence. */
export const refused = (failure: Problem): Refused => {
  const [first, ...rest] = failure.diagnostics;
  return {
    status: "refused",
    problem: primaryMessage(failure),
    diagnostics: [first, ...rest] as never,
  };
};

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

export type Command =
  | { readonly action: "diff"; readonly target: DiffTarget }
  | { readonly action: "publish"; readonly content: NormalizedContent }
  | { readonly action: "update"; readonly id: ArtifactId; readonly content: NormalizedContent }
  | { readonly action: "patch"; readonly id: ArtifactId; readonly patch: PatchPlan };

export const commandFromInput = (input: Input): Outcome<Command> => {
  switch (input.action) {
    case "diff":
      return succeed({ action: "diff", target: input.target });
    case "publish": {
      const normalized = normalizeContent(input.content);
      if (normalized._tag === "Failure") return normalized;
      return succeed({ action: "publish", content: normalized.success });
    }
    case "update": {
      const id = artifactId(input.id, `update id must be an artifact id that starts with \`art_\``);
      if (id._tag === "Failure") return id;
      const normalized = normalizeContent(input.content);
      if (normalized._tag === "Failure") return normalized;
      return succeed({ action: "update", id: id.success, content: normalized.success });
    }
    case "patch": {
      const id = artifactId(input.id, `patch id must be an artifact id that starts with \`art_\``);
      if (id._tag === "Failure") return id;
      return succeed({ action: "patch", id: id.success, patch: input.patch });
    }
    default: {
      const _exhaustive: never = input;
      return _exhaustive;
    }
  }
};

// ---------------------------------------------------------------------------
// Normalized domain documents
// ---------------------------------------------------------------------------

export type PageDocument = {
  readonly kind: "page";
  readonly title: Title;
  readonly html: Body;
};

export type ReportDocument = {
  readonly kind: "report";
  readonly title: Title;
  readonly markdown: Body;
};

export type DiagramDocument = {
  readonly kind: "diagram";
  readonly title: Title;
  readonly takeaway: Body;
  readonly mermaid: Mermaid;
  readonly caption?: string;
};

export type PrDocument = {
  readonly kind: "pr";
  readonly token: EvidenceToken;
  readonly review: Review;
};

export type NormalizedKpiSection = {
  readonly key?: SectionKey;
  readonly kind: "kpi";
  readonly heading: string;
  readonly items: NonEmpty<KpiCard>;
};

export type NormalizedChartSection = {
  readonly key?: SectionKey;
  readonly kind: "chart";
  readonly heading: string;
  readonly chart: ChartSection["chart"];
  readonly unit?: string;
  readonly note?: string;
  readonly data: NonEmpty<ChartDatum>;
};

export type NormalizedTableSection = {
  readonly key?: SectionKey;
  readonly kind: "table";
  readonly heading: string;
  readonly note?: string;
  readonly columns: NonEmpty<string>;
  readonly rows: ReadonlyArray<ReadonlyArray<string>>;
};

export type NormalizedDiagramSection = {
  readonly key?: SectionKey;
  readonly kind: "diagram";
  readonly heading: string;
  readonly mermaid: Mermaid;
  readonly caption?: string;
};

export type NormalizedCodeSection = {
  readonly key?: SectionKey;
  readonly kind: "code";
  readonly heading: string;
  readonly language?: string;
  readonly code: string;
  readonly at?: Citation;
};

export type NormalizedCalloutSection = {
  readonly key?: SectionKey;
  readonly kind: "callout";
  readonly heading: string;
  readonly tone?: CalloutSection["tone"];
  readonly markdown: string;
  readonly at?: Citation;
};

export type NormalizedEvidenceSection = {
  readonly key?: SectionKey;
  readonly kind: "evidence";
  readonly heading: string;
  readonly source: EvidenceSource;
  readonly note?: string;
};

export type NormalizedBoardSection =
  | NormalizedKpiSection
  | NormalizedChartSection
  | NormalizedTableSection
  | NormalizedDiagramSection
  | NormalizedCodeSection
  | NormalizedCalloutSection
  | NormalizedEvidenceSection;

export type BoardDocument = {
  readonly kind: "board";
  readonly title: Title;
  readonly summary?: string;
  readonly sections: NonEmpty<NormalizedBoardSection>;
};

export type LayoutBlockFor<L extends LayoutId> = L extends "comparison"
  ? ComparisonBlock
  : L extends "explainer"
    ? ExplainerBlock
    : L extends "pr-story"
      ? PrStoryBlock
      : L extends "plan"
        ? PlanBlock
        : L extends "dashboard"
          ? DashboardBlock
          : L extends "runbook"
            ? RunbookBlock
            : MapLayoutBlock;

export type LayoutDocument = {
  [L in LayoutId]: {
    readonly kind: "layout";
    readonly layout: L;
    readonly title: Title;
    readonly lead?: Body;
    readonly meta?: NonEmpty<MetaItem>;
    readonly blocks: NonEmpty<LayoutBlockFor<L>>;
  };
}[LayoutId];

export type StoredDocument =
  | PageDocument
  | ReportDocument
  | DiagramDocument
  | PrDocument
  | BoardDocument
  | LayoutDocument;

export type BrainRecipe = {
  readonly kind: "brain";
  readonly focus?: string;
};

export type SessionRecipe = {
  readonly kind: "session";
  readonly sessionID?: string;
  readonly includeChildren?: boolean;
};

export type NocturnaRecipe = {
  readonly kind: "nocturna";
  readonly days?: number;
  readonly limit?: number;
  readonly includeAnalyzed?: boolean;
};

export type Recipe = BrainRecipe | SessionRecipe | NocturnaRecipe;

export type NormalizedContent = StoredDocument | Recipe;

export const isStoredDocument = (content: NormalizedContent): content is StoredDocument =>
  content.kind === "page" ||
  content.kind === "report" ||
  content.kind === "diagram" ||
  content.kind === "pr" ||
  content.kind === "board" ||
  content.kind === "layout";

const normalizePage = (content: PageContent): Outcome<PageDocument> => {
  const checkedTitle = title(content.title, "the page title must not be empty");
  if (checkedTitle._tag === "Failure") return checkedTitle;
  const checkedHtml = body(
    content.html,
    "the page is empty; it must be one complete HTML document",
  );
  if (checkedHtml._tag === "Failure") return checkedHtml;
  return succeed({ kind: "page", title: checkedTitle.success, html: checkedHtml.success });
};

const normalizeReport = (content: ReportContent): Outcome<ReportDocument> => {
  const checkedTitle = title(content.title, "the report title must not be empty");
  if (checkedTitle._tag === "Failure") return checkedTitle;
  const checkedBody = body(content.markdown, "the report body must not be empty");
  if (checkedBody._tag === "Failure") return checkedBody;
  return succeed({
    kind: "report",
    title: checkedTitle.success,
    markdown: checkedBody.success,
  });
};

const normalizeDiagram = (content: DiagramContent): Outcome<DiagramDocument> => {
  const checkedTitle = title(content.title, "the diagram title must not be empty");
  if (checkedTitle._tag === "Failure") return checkedTitle;
  const checkedTakeaway = body(content.takeaway, "the diagram takeaway must not be empty");
  if (checkedTakeaway._tag === "Failure") return checkedTakeaway;
  const checkedMermaid = mermaid(content.mermaid, "the diagram Mermaid source must not be empty");
  if (checkedMermaid._tag === "Failure") return checkedMermaid;
  return succeed({
    kind: "diagram",
    title: checkedTitle.success,
    takeaway: checkedTakeaway.success,
    mermaid: checkedMermaid.success,
    ...(content.caption === undefined ? {} : { caption: content.caption }),
  });
};

export const normalizeBoardSection = (section: BoardSection): Outcome<NormalizedBoardSection> => {
  let keyField: { readonly key?: SectionKey } = {};
  if (section.key !== undefined) {
    const result = sectionKey(section.key);
    if (result._tag === "Failure") return result;
    keyField = { key: result.success };
  }
  switch (section.kind) {
    case "kpi": {
      const items = nonEmpty(section.items, `KPI section "${section.heading}" has no items`);
      if (items._tag === "Failure") return items;
      return succeed({
        ...keyField,
        kind: "kpi",
        heading: section.heading,
        items: items.success,
      });
    }
    case "chart": {
      const data = nonEmpty(section.data, `Chart section "${section.heading}" has no data points`);
      if (data._tag === "Failure") return data;
      return succeed({
        ...keyField,
        kind: "chart",
        heading: section.heading,
        chart: section.chart,
        ...(section.unit === undefined ? {} : { unit: section.unit }),
        ...(section.note === undefined ? {} : { note: section.note }),
        data: data.success,
      });
    }
    case "table": {
      const columns = nonEmpty(
        section.columns,
        `Table section "${section.heading}" has no columns`,
      );
      if (columns._tag === "Failure") return columns;
      for (const [rowIndex, row] of section.rows.entries()) {
        if (row.length !== columns.success.length)
          return failWith(
            "canvas/board-section",
            `Table section "${section.heading}" row ${rowIndex + 1} has ${row.length} cells; the table has ${columns.success.length} columns`,
          );
      }
      return succeed({
        ...keyField,
        kind: "table",
        heading: section.heading,
        ...(section.note === undefined ? {} : { note: section.note }),
        columns: columns.success,
        rows: section.rows,
      });
    }
    case "diagram": {
      const source = mermaid(
        section.mermaid,
        `Diagram section "${section.heading}" has an empty Mermaid source`,
      );
      if (source._tag === "Failure") return source;
      return succeed({
        ...keyField,
        kind: "diagram",
        heading: section.heading,
        mermaid: source.success,
        ...(section.caption === undefined ? {} : { caption: section.caption }),
      });
    }
    case "code":
      return succeed({
        ...keyField,
        kind: "code",
        heading: section.heading,
        code: section.code,
        ...(section.language === undefined ? {} : { language: section.language }),
        ...(section.at === undefined ? {} : { at: section.at }),
      });
    case "callout":
      return succeed({
        ...keyField,
        kind: "callout",
        heading: section.heading,
        markdown: section.markdown,
        ...(section.tone === undefined ? {} : { tone: section.tone }),
        ...(section.at === undefined ? {} : { at: section.at }),
      });
    case "evidence": {
      if (section.source.kind === "ripwire" && section.source.report === "impact") {
        if (section.source.target.trim() === "")
          return failWith(
            "canvas/board-section",
            `Evidence section "${section.heading}" uses source "ripwire-impact" and requires a symbol name in \`target\``,
          );
      }
      return succeed({
        ...keyField,
        kind: "evidence",
        heading: section.heading,
        source: section.source,
        ...(section.note === undefined ? {} : { note: section.note }),
      });
    }
    default: {
      const _exhaustive: never = section;
      return _exhaustive;
    }
  }
};

const normalizeBoard = (content: BoardContent): Outcome<BoardDocument> => {
  const checkedTitle = title(content.title, "the board title must not be empty");
  if (checkedTitle._tag === "Failure") return checkedTitle;
  const sections = nonEmpty(content.sections, "the board must contain at least one section");
  if (sections._tag === "Failure") return sections;

  const normalized: Array<NormalizedBoardSection> = [];
  const keys = new Set<string>();
  for (const section of sections.success) {
    const built = normalizeBoardSection(section);
    if (built._tag === "Failure") return built;
    if (built.success.key !== undefined) {
      if (keys.has(built.success.key))
        return failWith(
          "canvas/board-key",
          `board section key "${built.success.key}" appears more than once`,
        );
      keys.add(built.success.key);
    }
    normalized.push(built.success);
  }
  const first = normalized[0];
  if (first === undefined)
    return failWith("canvas/empty", "the board must contain at least one section");
  const summary =
    content.summary === undefined || content.summary.trim() === "" ? undefined : content.summary;
  return succeed({
    kind: "board",
    title: checkedTitle.success,
    ...(summary === undefined ? {} : { summary }),
    sections: [first, ...normalized.slice(1)],
  });
};

const normalizePr = (content: PrContent): Outcome<PrDocument> => {
  const token = evidenceToken(content.token);
  if (token._tag === "Failure") return token;
  return succeed({ kind: "pr", token: token.success, review: content.review });
};

type AnyLayoutBlock =
  | ComparisonBlock
  | ExplainerBlock
  | PrStoryBlock
  | PlanBlock
  | DashboardBlock
  | RunbookBlock
  | MapLayoutBlock;

const layoutBlockProblem = (message: string): Outcome<never> =>
  failWith("canvas/layout-block", message);

const requireLayoutItems = <T>(items: ReadonlyArray<T>, message: string): Outcome<NonEmpty<T>> =>
  nonEmpty(items, message, "canvas/layout-block");

const ensureLayoutItems = <B extends AnyLayoutBlock, T>(
  block: B,
  items: ReadonlyArray<T>,
  message: string,
): Outcome<B> => {
  const checked = requireLayoutItems(items, message);
  return checked._tag === "Failure" ? checked : succeed(block);
};

const validateSharedBlock = (block: SharedBlock): Outcome<AnyLayoutBlock> => {
  switch (block.kind) {
    case "prose":
    case "panel":
      return block.markdown.trim() === ""
        ? layoutBlockProblem(`layout ${block.kind} block must have non-empty markdown`)
        : succeed(block);
    case "table": {
      const columns = requireLayoutItems(
        block.columns,
        `layout table block "${block.heading}" has no columns`,
      );
      if (columns._tag === "Failure") return columns;
      for (const [index, row] of block.rows.entries())
        if (row.length !== columns.success.length)
          return layoutBlockProblem(
            `layout table block "${block.heading}" row ${index + 1} has ${row.length} cells; the table has ${columns.success.length} columns`,
          );
      return succeed(block);
    }
    case "checks":
      return ensureLayoutItems(
        block,
        block.items,
        `layout checks block "${block.heading}" has no items`,
      );
    case "timeline":
      return ensureLayoutItems(
        block,
        block.items,
        `layout timeline block "${block.heading}" has no items`,
      );
    case "sources":
      return ensureLayoutItems(
        block,
        block.items,
        `layout sources block "${block.heading}" has no items`,
      );
    case "metrics":
      return ensureLayoutItems(block, block.items, "layout metrics block has no items");
    case "chart":
      return ensureLayoutItems(
        block,
        block.items,
        `layout chart block "${block.heading}" has no items`,
      );
    case "diff":
      return ensureLayoutItems(
        block,
        block.lines,
        `layout diff block "${block.path}" has no lines`,
      );
    default: {
      const _exhaustive: never = block;
      return _exhaustive;
    }
  }
};

const validateComparisonBlock = (block: OptionsBlock | MatrixBlock): Outcome<AnyLayoutBlock> => {
  switch (block.kind) {
    case "options": {
      const items = requireLayoutItems(
        block.items,
        `layout options block "${block.heading}" has no options`,
      );
      if (items._tag === "Failure") return items;
      for (const item of items.success)
        if (
          item.effort !== undefined &&
          (!Number.isInteger(item.effort) || item.effort < 1 || item.effort > 5)
        )
          return layoutBlockProblem(`option "${item.name}" effort must be an integer from 1 to 5`);
      return succeed(block);
    }
    case "matrix": {
      const options = requireLayoutItems(
        block.options,
        `layout matrix block "${block.heading}" has no options`,
      );
      if (options._tag === "Failure") return options;
      const rows = requireLayoutItems(
        block.rows,
        `layout matrix block "${block.heading}" has no rows`,
      );
      if (rows._tag === "Failure") return rows;
      for (const [index, row] of rows.success.entries())
        if (row.cells.length !== options.success.length)
          return layoutBlockProblem(
            `layout matrix block "${block.heading}" row ${index + 1} has ${row.cells.length} cells; the matrix has ${options.success.length} options`,
          );
      return succeed(block);
    }
    default: {
      const _exhaustive: never = block;
      return _exhaustive;
    }
  }
};

const validatePlanBlock = (
  block: GanttBlock | PhasesBlock | MeasureTableBlock | GateBlock,
): Outcome<AnyLayoutBlock> => {
  switch (block.kind) {
    case "gantt": {
      const weeks = block.weeks ?? 5;
      const rows = requireLayoutItems(block.rows, "layout gantt block has no rows");
      if (rows._tag === "Failure") return rows;
      for (const row of rows.success)
        if (row.start < 1 || row.end < row.start || row.end > weeks)
          return layoutBlockProblem(`gantt row "${row.label}" must span weeks within 1..${weeks}`);
      for (const gate of block.gates ?? [])
        if (gate.week < 1 || gate.week > weeks)
          return layoutBlockProblem(`gantt gate "${gate.label}" week must be within 1..${weeks}`);
      return succeed(block);
    }
    case "phases": {
      const items = requireLayoutItems(block.items, "layout phases block has no phases");
      if (items._tag === "Failure") return items;
      for (const phase of items.success) {
        const deliverables = requireLayoutItems(
          phase.deliverables,
          `layout phase "${phase.name}" has no deliverables`,
        );
        if (deliverables._tag === "Failure") return deliverables;
      }
      return succeed(block);
    }
    case "measure-table":
      return ensureLayoutItems(
        block,
        block.rows,
        `layout measure-table block "${block.heading}" has no rows`,
      );
    case "gate":
      return ensureLayoutItems(block, block.thresholds, "layout gate block has no thresholds");
    default: {
      const _exhaustive: never = block;
      return _exhaustive;
    }
  }
};

const validateDashboardBlock = (
  block:
    | KpiBlock
    | LineChartBlock
    | HealthBlock
    | DashTableBlock
    | RecentBlock
    | CapacityBlock
    | AlertsBlock,
): Outcome<AnyLayoutBlock> => {
  switch (block.kind) {
    case "kpis":
      return ensureLayoutItems(block, block.items, "layout kpis block has no items");
    case "line-chart":
      return ensureLayoutItems(
        block,
        block.items,
        `layout line-chart block "${block.heading}" has no data points`,
      );
    case "health":
      return ensureLayoutItems(
        block,
        block.items,
        `layout health block "${block.heading}" has no services`,
      );
    case "dash-table":
      return ensureLayoutItems(
        block,
        block.rows,
        `layout dash-table block "${block.heading}" has no rows`,
      );
    case "recent":
      return ensureLayoutItems(
        block,
        block.items,
        `layout recent block "${block.heading}" has no items`,
      );
    case "capacity": {
      const items = requireLayoutItems(
        block.items,
        `layout capacity block "${block.heading}" has no meters`,
      );
      if (items._tag === "Failure") return items;
      for (const item of items.success)
        if (!Number.isInteger(item.percent) || item.percent < 0 || item.percent > 100)
          return layoutBlockProblem(
            `capacity meter "${item.label}" percent must be an integer from 0 to 100`,
          );
      return succeed(block);
    }
    case "alerts":
      return ensureLayoutItems(
        block,
        block.items,
        `layout alerts block "${block.heading}" has no alerts`,
      );
    default: {
      const _exhaustive: never = block;
      return _exhaustive;
    }
  }
};

const validatePrStoryBlock = (
  block: StepsBlock | CheckFactsBlock | AnnotationsBlock,
): Outcome<AnyLayoutBlock> => {
  switch (block.kind) {
    case "steps": {
      const items = requireLayoutItems(block.items, "layout steps block has no steps");
      if (items._tag === "Failure") return items;
      for (const step of items.success) {
        const evidence = step.evidence;
        if (evidence.kind === "diff" && evidence.lines.length === 0)
          return layoutBlockProblem(`step "${step.title}" diff evidence has no lines`);
        if (evidence.kind === "trace" && evidence.rows.length === 0)
          return layoutBlockProblem(`step "${step.title}" trace evidence has no rows`);
        if (evidence.kind === "tests" && evidence.lines.length === 0)
          return layoutBlockProblem(`step "${step.title}" tests evidence has no lines`);
      }
      return succeed(block);
    }
    case "check-facts":
      return ensureLayoutItems(
        block,
        block.items,
        `layout check-facts block "${block.heading}" has no checks`,
      );
    case "annotations": {
      const files = requireLayoutItems(
        block.files,
        `layout annotations block "${block.heading}" has no files`,
      );
      if (files._tag === "Failure") return files;
      for (const file of files.success)
        if (file.lines.length === 0)
          return layoutBlockProblem(`annotations file "${file.path}" has no lines`);
      return succeed(block);
    }
    default: {
      const _exhaustive: never = block;
      return _exhaustive;
    }
  }
};

const validateRunbookBlock = (
  block:
    | TriggersBlock
    | FactsBlock
    | RollbackBlock
    | VerifyTableBlock
    | EscalationBlock
    | TicketsBlock,
): Outcome<AnyLayoutBlock> => {
  switch (block.kind) {
    case "triggers":
      return ensureLayoutItems(
        block,
        block.items,
        `layout triggers block "${block.heading}" has no triggers`,
      );
    case "facts":
      return ensureLayoutItems(
        block,
        block.items,
        `layout facts block "${block.heading}" has no facts`,
      );
    case "rollback":
      return ensureLayoutItems(
        block,
        block.items,
        `layout rollback block "${block.heading}" has no steps`,
      );
    case "verify-table":
      return ensureLayoutItems(
        block,
        block.rows,
        `layout verify-table block "${block.heading}" has no rows`,
      );
    case "escalation":
      return ensureLayoutItems(
        block,
        block.items,
        `layout escalation block "${block.heading}" has no steps`,
      );
    case "tickets":
      return ensureLayoutItems(
        block,
        block.items,
        `layout tickets block "${block.heading}" has no tickets`,
      );
    default: {
      const _exhaustive: never = block;
      return _exhaustive;
    }
  }
};

const validateMapBlock = (block: MapBlock): Outcome<AnyLayoutBlock> => {
  const blocks = requireLayoutItems(block.blocks, "layout map block has no blocks");
  if (blocks._tag === "Failure") return blocks;
  for (const container of blocks.success) {
    const nodes = container.nodes ?? [];
    const subblocks = container.subblocks ?? [];
    if (nodes.length === 0 && subblocks.length === 0)
      return layoutBlockProblem(`map block "${container.label}" has no nodes or subblocks`);
    for (const sub of subblocks)
      if (sub.nodes.length === 0)
        return layoutBlockProblem(`map subblock "${sub.label}" has no nodes`);
  }
  if (block.phases !== undefined && block.phases.length === 0)
    return layoutBlockProblem("layout map block phases must not be empty when provided");
  if (block.legend !== undefined && block.legend.length === 0)
    return layoutBlockProblem("layout map block legend must not be empty when provided");
  return succeed(block);
};

const validateLayoutBlock = (block: AnyLayoutBlock): Outcome<AnyLayoutBlock> => {
  switch (block.kind) {
    case "prose":
    case "panel":
    case "table":
    case "checks":
    case "timeline":
    case "sources":
    case "metrics":
    case "chart":
    case "diff":
      return validateSharedBlock(block as SharedBlock);
    case "options":
    case "matrix":
      return validateComparisonBlock(block);
    case "scope":
      return block.text.trim() === ""
        ? layoutBlockProblem("layout scope block must have non-empty text")
        : succeed(block);
    case "gantt":
    case "phases":
    case "measure-table":
    case "gate":
      return validatePlanBlock(block);
    case "kpis":
    case "line-chart":
    case "health":
    case "dash-table":
    case "recent":
    case "capacity":
    case "alerts":
      return validateDashboardBlock(block);
    case "steps":
    case "check-facts":
    case "annotations":
      return validatePrStoryBlock(block);
    case "triggers":
    case "facts":
    case "rollback":
    case "verify-table":
    case "escalation":
    case "tickets":
      return validateRunbookBlock(block);
    case "map":
      return validateMapBlock(block);
    default: {
      const _exhaustive: never = block;
      return _exhaustive;
    }
  }
};

const normalizeLayout = (content: LayoutContent): Outcome<LayoutDocument> => {
  const checkedTitle = title(content.title, "the layout title must not be empty");
  if (checkedTitle._tag === "Failure") return checkedTitle;
  let lead: Body | undefined;
  if (content.lead !== undefined) {
    const checkedLead = body(content.lead, "the layout lead must not be empty");
    if (checkedLead._tag === "Failure") return checkedLead;
    lead = checkedLead.success;
  }
  let meta: NonEmpty<MetaItem> | undefined;
  if (content.meta !== undefined) {
    const checkedMeta = requireLayoutItems(
      content.meta,
      "the layout meta must contain at least one item",
    );
    if (checkedMeta._tag === "Failure") return checkedMeta;
    meta = checkedMeta.success;
  }
  const rawBlocks: ReadonlyArray<AnyLayoutBlock> = [
    ...content.blocks,
  ] as ReadonlyArray<AnyLayoutBlock>;
  const blocks = requireLayoutItems(rawBlocks, "the layout must contain at least one block");
  if (blocks._tag === "Failure") return blocks;
  const validated: Array<AnyLayoutBlock> = [];
  for (const block of blocks.success) {
    const checked = validateLayoutBlock(block);
    if (checked._tag === "Failure") return checked;
    validated.push(checked.success);
  }
  const first = validated[0];
  if (first === undefined) return layoutBlockProblem("the layout must contain at least one block");
  return succeed({
    kind: "layout",
    layout: content.layout,
    title: checkedTitle.success,
    ...(lead === undefined ? {} : { lead }),
    ...(meta === undefined ? {} : { meta }),
    blocks: [first, ...validated.slice(1)],
  } as LayoutDocument);
};

/** Decode-time style normalization: permissive wire payload to domain safety. */
export const normalizeContent = (content: Content): Outcome<NormalizedContent> => {
  switch (content.kind) {
    case "page":
      return normalizePage(content);
    case "report":
      return normalizeReport(content);
    case "diagram":
      return normalizeDiagram(content);
    case "pr":
      return normalizePr(content);
    case "board":
      return normalizeBoard(content);
    case "layout":
      return normalizeLayout(content);
    case "brain":
      return succeed({
        kind: "brain",
        ...(content.focus === undefined ? {} : { focus: content.focus }),
      });
    case "session":
      return succeed({
        kind: "session",
        ...(content.sessionID === undefined ? {} : { sessionID: content.sessionID }),
        ...(content.includeChildren === undefined
          ? {}
          : { includeChildren: content.includeChildren }),
      });
    case "nocturna":
      return succeed({
        kind: "nocturna",
        ...(content.days === undefined ? {} : { days: content.days }),
        ...(content.limit === undefined ? {} : { limit: content.limit }),
        ...(content.includeAnalyzed === undefined
          ? {}
          : { includeAnalyzed: content.includeAnalyzed }),
      });
    default: {
      const _exhaustive: never = content;
      return _exhaustive;
    }
  }
};
