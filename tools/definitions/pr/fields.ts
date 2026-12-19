import { Schema } from "effect";

export const TYPES = [
  "feat",
  "fix",
  "refactor",
  "docs",
  "style",
  "test",
  "build",
  "ci",
  "chore",
  "perf",
  "revert",
] as const;

export type Type = (typeof TYPES)[number];

const Check = Schema.Struct({
  check: Schema.String.annotate({
    description: "The command or check that ran.",
  }),
  result: Schema.String.annotate({
    description: "What it returned. Not `passed`, but what it said.",
  }),
});

export const Commit = Schema.Struct({
  files: Schema.Array(Schema.String).annotate({
    description:
      "Project-relative paths to stage with `git add --`. Untracked files outside this list stay untouched.",
  }),
  description: Schema.String.annotate({
    description: "One sentence (8 to 25 words) for `# Description` in the commit message.",
  }),
  changes: Schema.Array(Schema.String).annotate({
    description: "One to four concrete staged-change bullets for `# Changes`.",
  }),
});

export type Commit = typeof Commit.Type;

const Fields = Schema.Struct({
  action: Schema.optionalKey(Schema.Literals(["open", "compose"])).annotate({
    description:
      'Defaults to `"open"`. Pass `"compose"` to validate and return `{ title, body }` in memory without calling git or gh.',
  }),
  cwd: Schema.optionalKey(Schema.String).annotate({
    description:
      "Repository directory to run in. Defaults to the calling session's active worktree directory.",
  }),
  reviewers: Schema.optionalKey(Schema.Array(Schema.String)).annotate({
    description:
      "Every subagent reviewer session ID for action `open`. Omit this field when no reviewer ran. Each ID must start with `ses_`; opening waits for every ID to finish successfully before commit, push, or pull request work.",
  }),
  commit: Schema.optionalKey(Commit).annotate({
    description:
      "Optional atomic commit step run before pushing. Formats the Phase B commit message from `type`, `scope`, `subject`, `breaking`, and these fields, stages `commit.files`, and commits.",
  }),
  type: Schema.Literals([...TYPES]).annotate({
    description: "Conventional-commit type. One of them, not a new one.",
  }),
  scope: Schema.String.annotate({
    description:
      "Lowercase noun naming the changed area, written the way the repository writes it. A real symbol when one carries the change.",
  }),
  subject: Schema.String.annotate({
    description:
      "Imperative subject with no trailing period and no type or scope. One clause: two clauses joined by `and`, `;` or `,` is two pull requests.",
  }),
  summary: Schema.String.annotate({
    description:
      "The issue this pull request resolves, in plain words. It goes under the `## Summary` heading the body writes, so bring no heading of your own. One paragraph or several short ones. When `closes` is present, the closing line is prefixed automatically, so do not write `Fixes #` yourself. The body describes the change, not the commits: no SHA, no numbered commit list.",
  }),
  fix: Schema.String.annotate({
    description:
      "How the change solves the issue named in `summary`: the mechanism, with real symbols and paths. It goes under the `## How it fixes it` heading the body writes, so bring no heading of your own.",
  }),
  scopeItems: Schema.Array(Schema.String).annotate({
    description:
      "The bullets under `## How it fixes it`, after the `fix` prose: real symbols and paths, grouped by what belongs together. At least one.",
  }),
  validation: Schema.Array(Check).annotate({
    description:
      "The `## Validation` bullets. One entry per command that ran, and what it returned. At least one; an empty list is a claim of evidence that does not exist. A branch that changed a code file adds one entry for `ripwire . --quality-delta` and one for `ripwire . --test-gate=<paths> --json`, both run after the last change.",
  }),
  risk: Schema.String.annotate({
    description:
      "What it touches, how to revert it, and what stays broken on trunk if it does not land.",
  }),
  tradeoffs: Schema.optionalKey(Schema.String).annotate({
    description:
      "The alternative a reviewer would otherwise ask about, and why this one won. Omit it when there is nothing to say; a section holding `None.` is a section nobody reads.",
  }),
  breaking: Schema.optionalKey(Schema.String).annotate({
    description:
      "What no longer works and the migration it needs. Present puts `!` in the title and renders `## Breaking Changes`; absent leaves both out.",
  }),
  closes: Schema.optionalKey(
    Schema.Array(Schema.Int.check(Schema.isGreaterThanOrEqualTo(1))),
  ).annotate({
    description:
      "GitHub issue numbers in this repository that this pull request closes on merge into the default branch. Renders `Fixes #<n>` as the first line of the `## Summary` body, followed by `. ` before the summary text. GitHub and GitLab both honor the keyword on merge into the default branch. A non-default `base` leaves the keyword inert. GitHub links at most ten issues to one pull request.",
  }),
  base: Schema.optionalKey(Schema.String).annotate({
    description:
      "Branch this pull request targets. Omit it for the repository default branch. Name a parent branch for a stack.",
  }),
});

export type Fields = typeof Fields.Type;

export const Close = Schema.Struct({
  action: Schema.Literals(["close"]).annotate({
    description:
      "Close one open pull request as superseded. Refused unless `supersedeReason` is stated and `acknowledgedCommits` names every head commit.",
  }),
  cwd: Schema.optionalKey(Schema.String).annotate({
    description:
      "Repository directory to run in. Defaults to the calling session's active worktree directory.",
  }),
  number: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)).annotate({
    description: "Pull request number to close.",
  }),
  supersedeReason: Schema.String.annotate({
    description:
      "Why this pull request is superseded instead of merged. Posted as the closing comment, so it must name the lineage that replaces it. Must not be empty.",
  }),
  acknowledgedCommits: Schema.optionalKey(Schema.Array(Schema.String)).annotate({
    description:
      "Every commit on the pull request head that closing abandons, as full or short SHAs of at least seven characters. The close is refused while any head commit is unacknowledged or any entry matches no head commit.",
  }),
});

export type Close = typeof Close.Type;

export const StackAction = Schema.Struct({
  action: Schema.Literals(["stack"]).annotate({
    description: "Create, link, or extend a native GitHub stack through the REST Stacks API.",
  }),
  cwd: Schema.optionalKey(Schema.String).annotate({
    description: "Repository directory to run in. Defaults to the calling session worktree.",
  }),
  prs: Schema.Array(Schema.Int.check(Schema.isGreaterThanOrEqualTo(1))).annotate({
    description:
      "Open PR numbers in stack order, bottom first. Minimum 2, maximum 100, all distinct.",
  }),
  stackNumber: Schema.optionalKey(Schema.Int.check(Schema.isGreaterThanOrEqualTo(1))).annotate({
    description: "Existing stack number to append to. Omit to create or converge the stack.",
  }),
});

export type StackAction = typeof StackAction.Type;

export const Land = Schema.Struct({
  action: Schema.Literals(["land"]).annotate({
    description: "Submit one asynchronous merge request for a PR or native stack group.",
  }),
  cwd: Schema.optionalKey(Schema.String).annotate({
    description: "Repository directory to run in. Defaults to the calling session worktree.",
  }),
  stackNumber: Schema.optionalKey(Schema.Int.check(Schema.isGreaterThanOrEqualTo(1))),
  prs: Schema.optionalKey(Schema.Array(Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)))),
  top: Schema.optionalKey(Schema.Int.check(Schema.isGreaterThanOrEqualTo(1))),
  sha: Schema.String.annotate({
    description: "Full head SHA of top verified by the caller. Land refuses if the head moved.",
  }),
  method: Schema.optionalKey(Schema.Literals(["merge", "squash", "rebase"])),
  into: Schema.optionalKey(Schema.Literals(["default", "direct", "queue"])),
  when: Schema.optionalKey(Schema.Literals(["now", "ready"])).annotate({
    description:
      "`now` submits merge-async. `ready` enables GraphQL auto-merge with includeStack for a native stack. Default now.",
  }),
});

export type Land = typeof Land.Type;

export const LandStatus = Schema.Struct({
  action: Schema.Literals(["land-status"]).annotate({
    description: "Read one asynchronous merge result by UUID. Never resubmits.",
  }),
  cwd: Schema.optionalKey(Schema.String),
  pr: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
  uuid: Schema.String,
});

export type LandStatus = typeof LandStatus.Type;

export const Input = Schema.Union([Close, StackAction, Land, LandStatus, Fields]);

export type Input = typeof Input.Type;

export const DESCRIPTION = `Compose, lint, commit, push, open or update, and close GitHub pull requests.
\`compose\` validates title and body in memory. \`open\` stages named files, commits, pushes, and converges idempotently. \`reviewers\` adds reviewer gates. \`close\` requires \`supersedeReason\` and \`acknowledgedCommits\`. \`stack\` links a native stack, \`land\` submits one async merge or arms stack auto-merge with a required SHA, and \`land-status\` reads the UUID. Code changes require \`ripwire . --quality-delta\` and \`ripwire . --test-gate=<paths> --json\` validation entries. A branch that changed no code file states that fact.`;

export const Finding = Schema.Struct({
  rule: Schema.String,
  detail: Schema.String,
});

export type Finding = typeof Finding.Type;

const Lint = Schema.Struct({
  status: Schema.Literals(["lint-failed"]).annotate({
    description: "Nothing was committed, pushed, or opened. `problems` says what to change.",
  }),
  problems: Schema.String,
  title: Schema.String.annotate({
    description: "The title as composed, so a rule can be read against what it produced.",
  }),
  body: Schema.String.annotate({
    description: "The body as composed, so a rule can be read against it.",
  }),
});

const Composed = Schema.Struct({
  status: Schema.Literals(["composed"]).annotate({
    description: "Validated in memory without calling git or gh.",
  }),
  title: Schema.String,
  body: Schema.String,
});

const Verdict = Schema.Struct({
  status: Schema.Literals(["created", "updated"]),
  number: Schema.Number,
  url: Schema.String,
  branch: Schema.String,
  base: Schema.String,
  title: Schema.String,
  body: Schema.String,
  committed: Schema.optionalKey(Schema.Boolean),
  pushed: Schema.Boolean.annotate({
    description: "False when the remote already held every commit on this branch.",
  }),
  changed: Schema.Boolean.annotate({
    description: "False when the pull request already held this exact title and body.",
  }),
  problems: Schema.optionalKey(Schema.String),
});

const Closed = Schema.Struct({
  status: Schema.Literals(["closed"]),
  number: Schema.Number,
  url: Schema.String,
  headRefName: Schema.String,
  title: Schema.String,
  problems: Schema.optionalKey(Schema.String),
});

const Failed = Schema.Struct({
  status: Schema.Literals(["failed"]),
  problems: Schema.String,
  committed: Schema.optionalKey(Schema.Boolean),
  pushed: Schema.Boolean,
  draft: Schema.Boolean.annotate({
    description:
      "True when a pull request exists and GitHub made it a draft despite no draft flag. It is never created as one.",
  }),
  directory: Schema.optionalKey(Schema.String),
});

const Stacked = Schema.Struct({
  status: Schema.Literals(["stacked"]),
  stack: Schema.Number,
  base: Schema.String,
  prs: Schema.Array(Schema.Number),
  changed: Schema.Boolean,
  url: Schema.String,
});

const StackFailed = Schema.Struct({
  status: Schema.Literals(["stack-failed"]),
  problems: Schema.String,
  stack: Schema.optionalKey(Schema.Number),
  prs: Schema.Array(Schema.Number),
});

const Landed = Schema.Struct({
  status: Schema.Literals(["landed"]),
  prs: Schema.Array(Schema.Number),
  mergeCommit: Schema.String,
});

const Armed = Schema.Struct({
  status: Schema.Literals(["armed"]),
  prs: Schema.Array(Schema.Number),
  method: Schema.optionalKey(Schema.Literals(["MERGE", "SQUASH", "REBASE"])),
  stackScoped: Schema.Boolean,
});

const QueueRow = Schema.Struct({
  number: Schema.Number,
  state: Schema.Literals(["QUEUED", "AWAITING_CHECKS", "MERGEABLE", "UNMERGEABLE", "LOCKED"]),
  position: Schema.optionalKey(Schema.Number),
  estimatedTimeToMerge: Schema.optionalKey(Schema.Number),
});

const Queued = Schema.Struct({
  status: Schema.Literals(["queued"]),
  prs: Schema.Array(Schema.Number),
  queue: Schema.Array(QueueRow),
  problems: Schema.optionalKey(Schema.String),
});

const Pending = Schema.Struct({
  status: Schema.Literals(["pending"]),
  prs: Schema.Array(Schema.Number),
  uuid: Schema.String,
});

const LandFailed = Schema.Struct({
  status: Schema.Literals(["land-failed"]),
  problems: Schema.String,
  prs: Schema.Array(Schema.Number),
  uuid: Schema.optionalKey(Schema.String),
});

const LandExpired = Schema.Struct({
  status: Schema.Literals(["land-expired"]),
  prs: Schema.Array(Schema.Number),
  problems: Schema.String,
});

export const Output = Schema.Union([
  Lint,
  Composed,
  Verdict,
  Failed,
  Closed,
  Stacked,
  StackFailed,
  Landed,
  Armed,
  Queued,
  Pending,
  LandFailed,
  LandExpired,
]);

export type Output = typeof Output.Type;
