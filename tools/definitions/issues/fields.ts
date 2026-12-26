import { Schema } from "effect";

export const CATEGORIES = [
  "tooling",
  "host",
  "playbook",
  "principle",
  "workaround",
  "contract",
] as const;
export const SEVERITIES = ["high", "medium"] as const;

const Text = (description: string) =>
  Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(4_000)).annotate({ description });

export const Finding = Schema.Struct({
  key: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200)).annotate({
    description:
      "Stable identity for deduplication: category:repo-relative path#symbol-or-rule. Reuse the same key for the same defect across runs.",
  }),
  title: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(160)).annotate({
    description:
      "One line naming the defect. The tool adds the [source] prefix and caps it at 72 characters.",
  }),
  severity: Schema.Literals(SEVERITIES).annotate({
    description:
      "high = a rule is dropped, the host contract is wrong, or measured repeated waste. medium = recurring waste with a concrete fix. Low findings are not filed.",
  }),
  category: Schema.Literals(CATEGORIES).annotate({
    description:
      "The finding class: tooling, host contract, playbook, principle, repeated workaround, or contract defect.",
  }),
  symptom: Text(
    "The observed failure or waste, with token, retry, or error counts. No session IDs or local paths.",
  ),
  rootCause: Text(
    "The exact repo-relative file path, symbol, tool schema, hook, or SKILL.md rule responsible.",
  ),
  required: Schema.optionalKey(
    Text("The contract that must hold: the expected behavior, type, or invariant."),
  ),
  fix: Text("The concrete change that fixes the root cause or restores the contract."),
  proof: Schema.optionalKey(
    Text("How to prove the fix works: the test, command, oracle, or validation evidence."),
  ),
  evidence: Schema.optionalKey(
    Schema.Array(Schema.String.check(Schema.isMaxLength(1_000))).annotate({
      description:
        "Optional measurements or source references. No session IDs, local paths, or transcript excerpts.",
    }),
  ),
});

export type Finding = typeof Finding.Type & { readonly source?: string };

const Repo = Schema.optionalKey(Schema.String).annotate({
  description:
    "Repository in owner/name form. For search and labels, GitLab group/namespace/project is accepted too. Defaults to the origin remote.",
});

const Cwd = Schema.optionalKey(Schema.String).annotate({
  description: "Repository directory. Defaults to the calling session's directory.",
});

const IssueNumber = Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)).annotate({
  description: "Issue number in the repository.",
});

const Limit = Schema.optionalKey(
  Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 100 })),
).annotate({
  description: "Rows to return. Defaults to 30 for search and 100 for labels.",
});

const FileAction = Schema.Struct({
  action: Schema.optionalKey(Schema.Literals(["file", "dry-run"])).annotate({
    description: 'Defaults to "file". "dry-run" renders without creating.',
  }),
  repo: Repo,
  cwd: Cwd,
  source: Schema.optionalKey(
    Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(32)),
  ).annotate({
    description:
      'Agent or audit that files the finding. Defaults to "nocturna". Sets the title prefix, source label, dedup marker, and artifact folder.',
  }),
  issues: Schema.optionalKey(Schema.Array(Finding)).annotate({
    description:
      'Findings to file for "file" or "dry-run". The tool drops duplicate keys, files at most five issues per call, and skips a key already present in an open or closed issue for the same source.',
  }),
});

const SearchAction = Schema.Struct({
  action: Schema.Literals(["search"]),
  repo: Repo,
  cwd: Cwd,
  query: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(500))).annotate({
    description:
      "Search text: a package, symbol, or error phrase. Omit to list the issues in the selected state.",
  }),
  state: Schema.optionalKey(Schema.Literals(["open", "closed", "all"])).annotate({
    description: 'Issue state. Defaults to "all".',
  }),
  withBody: Schema.optionalKey(Schema.Boolean).annotate({
    description: "Include each issue body in its row. Defaults to false.",
  }),
  limit: Limit,
});

const LabelsAction = Schema.Struct({
  action: Schema.Literals(["labels"]),
  repo: Repo,
  cwd: Cwd,
  limit: Limit,
});

const ViewAction = Schema.Struct({
  action: Schema.Literals(["view"]),
  repo: Repo,
  cwd: Cwd,
  number: IssueNumber,
});

const Selector = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(500));

const EditAction = Schema.Struct({
  action: Schema.Literals(["edit"]),
  repo: Repo,
  cwd: Cwd,
  number: IssueNumber,
  body: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(65_536))).annotate({
    description: "Full replacement issue body. Cannot be combined with check or uncheck.",
  }),
  check: Schema.optionalKey(Schema.Array(Selector)).annotate({
    description:
      "Checklist item selectors to mark done. Each selector must match exactly one task-list item by text.",
  }),
  uncheck: Schema.optionalKey(Schema.Array(Selector)).annotate({
    description:
      "Checklist item selectors to mark not done. Each selector must match exactly one task-list item by text.",
  }),
});

const CommentAction = Schema.Struct({
  action: Schema.Literals(["comment"]),
  repo: Repo,
  cwd: Cwd,
  number: IssueNumber,
  body: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(65_536)).annotate({
    description: "Comment body.",
  }),
});

const CloseAction = Schema.Struct({
  action: Schema.Literals(["close"]),
  repo: Repo,
  cwd: Cwd,
  number: IssueNumber,
  comment: Schema.optionalKey(
    Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(65_536)),
  ).annotate({
    description: "Optional closing comment posted before the issue closes.",
  }),
  reason: Schema.optionalKey(Schema.Literals(["completed", "not-planned"])).annotate({
    description: 'Close reason. Defaults to "completed".',
  }),
});

const ProjectAction = Schema.Struct({
  action: Schema.Literals(["project"]),
  repo: Repo,
  cwd: Cwd,
  number: IssueNumber,
  project: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)).annotate({
    description: "GitHub Project number from the project URL.",
  }),
  owner: Schema.optionalKey(Schema.String.check(Schema.isMinLength(1))).annotate({
    description: 'Project owner login or "@me". Defaults to the repository owner.',
  }),
  field: Schema.optionalKey(Schema.String.check(Schema.isMinLength(1))).annotate({
    description: 'Single-select project field name. Defaults to "Status".',
  }),
  value: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200)).annotate({
    description: "Option name to set on the field.",
  }),
});

export const Input = Schema.Union([
  SearchAction,
  LabelsAction,
  ViewAction,
  EditAction,
  CommentAction,
  CloseAction,
  ProjectAction,
  FileAction,
]);

export type Input = typeof Input.Type;
export type Fields = typeof FileAction.Type;
export type SearchFields = typeof SearchAction.Type;
export type LabelFields = typeof LabelsAction.Type;
export type ViewFields = typeof ViewAction.Type;
export type EditFields = typeof EditAction.Type;
export type CommentFields = typeof CommentAction.Type;
export type CloseFields = typeof CloseAction.Type;
export type ProjectFields = typeof ProjectAction.Type;

const Created = Schema.Struct({
  key: Schema.String,
  number: Schema.Int,
  url: Schema.String,
});

const Skipped = Schema.Struct({
  key: Schema.String,
  reason: Schema.Literals(["exists-open", "exists-closed", "duplicate", "cap"]),
});

const Rendered = Schema.Struct({
  key: Schema.String,
  title: Schema.String,
  labels: Schema.Array(Schema.String),
  body: Schema.String,
});

export const FileOutput = Schema.Struct({
  status: Schema.Literals(["filed", "dry-run"]),
  repo: Schema.String,
  created: Schema.Array(Created),
  skipped: Schema.Array(Skipped),
  rendered: Schema.optionalKey(Schema.Array(Rendered)),
  artifact: Schema.optionalKey(Schema.String),
  problems: Schema.optionalKey(Schema.String),
});

export const SearchRow = Schema.Struct({
  number: Schema.Int,
  title: Schema.String,
  state: Schema.String,
  labels: Schema.Array(Schema.String),
  url: Schema.String,
  body: Schema.optionalKey(Schema.String),
});

export const SearchOutput = Schema.Struct({
  status: Schema.Literal("searched"),
  repo: Schema.String,
  rows: Schema.Array(SearchRow),
  problems: Schema.optionalKey(Schema.String),
});

export const LabelRow = Schema.Struct({
  name: Schema.String,
  description: Schema.String,
  color: Schema.String.annotate({ description: "Hex color without the leading #." }),
});

export const LabelOutput = Schema.Struct({
  status: Schema.Literal("listed"),
  repo: Schema.String,
  labels: Schema.Array(LabelRow),
  problems: Schema.optionalKey(Schema.String),
});

export const ViewOutput = Schema.Struct({
  status: Schema.Literal("viewed"),
  repo: Schema.String,
  number: Schema.Int,
  title: Schema.String,
  state: Schema.Literals(["open", "closed"]),
  labels: Schema.Array(Schema.String),
  body: Schema.String,
  url: Schema.String,
});

export const EditOutput = Schema.Struct({
  status: Schema.Literals(["edited", "unchanged"]),
  repo: Schema.String,
  number: Schema.Int,
});

export const CommentOutput = Schema.Struct({
  status: Schema.Literal("commented"),
  repo: Schema.String,
  number: Schema.Int,
  url: Schema.optionalKey(Schema.String),
});

export const CloseOutput = Schema.Struct({
  status: Schema.Literal("closed"),
  repo: Schema.String,
  number: Schema.Int,
  changed: Schema.Boolean,
});

export const ProjectOutput = Schema.Struct({
  status: Schema.Literals(["updated", "unchanged"]),
  repo: Schema.String,
  number: Schema.Int,
  project: Schema.Int,
  owner: Schema.String,
  field: Schema.String,
  value: Schema.String,
});

export const Output = Schema.Union([
  FileOutput,
  SearchOutput,
  LabelOutput,
  ViewOutput,
  EditOutput,
  CommentOutput,
  CloseOutput,
  ProjectOutput,
]);

export type FileOutput = typeof FileOutput.Type;
export type SearchRow = typeof SearchRow.Type;
export type SearchOutput = typeof SearchOutput.Type;
export type LabelRow = typeof LabelRow.Type;
export type LabelOutput = typeof LabelOutput.Type;
export type ViewOutput = typeof ViewOutput.Type;
export type EditOutput = typeof EditOutput.Type;
export type CommentOutput = typeof CommentOutput.Type;
export type CloseOutput = typeof CloseOutput.Type;
export type ProjectOutput = typeof ProjectOutput.Type;
export type Output = typeof Output.Type;

export const DESCRIPTION = `File deduplicated findings as GitHub issues, or search, view, edit, comment, close, and project-manage issues.
Actions: "file" creates up to five findings with source and severity labels; "dry-run" renders them; "search" lists or queries issues; "labels" lists labels; "view" reads one issue body; "edit" replaces a body or checks checklist items; "comment" posts; "close" closes with an optional comment; "project" sets a single-select project field. Search and labels support GitHub and GitLab; the other actions need GitHub.`;
