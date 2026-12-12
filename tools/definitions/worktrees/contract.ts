import { Schema } from "effect";
import { BUCKETS } from "./classify";

const Bucket = Schema.Literals([...BUCKETS]);

export const List = Schema.Struct({
  action: Schema.optionalKey(Schema.Literals(["list"])).annotate({
    description: "Survey the worktrees. The default when `action` is omitted.",
  }),
  repo: Schema.optionalKey(Schema.String).annotate({
    description: "Repository to inspect. Defaults to the project directory.",
  }),
});

export const Row = Schema.Struct({
  path: Schema.String,
  branch: Schema.String,
  head: Schema.String,
  ageDays: Schema.Number,
  merged: Schema.Union([Schema.Boolean, Schema.Literals(["unknown"])]).annotate({
    description:
      "`unknown` when the trunk's remote ref does not resolve, which is not the same as false.",
  }),
  dirty: Schema.String,
  remote: Schema.String,
  pr: Schema.String,
  bucket: Bucket,
});

export const Counts = Schema.Struct({
  "hold-wip": Schema.Number,
  "hold-unpushed": Schema.Number,
  safe: Schema.Number,
  review: Schema.Number,
});

export const Start = Schema.Struct({
  action: Schema.Literals(["start"]).annotate({
    description: "Open a worktree for this change and move this session into it.",
  }),
  name: Schema.String.annotate({
    description:
      "Directory name and, unless `branch` says otherwise, the new branch name. Lowercase kebab-case, at most 40 characters.",
  }),
  branch: Schema.optionalKey(Schema.String).annotate({
    description:
      "Branch to put the worktree on. Defaults to `name`. A branch that already exists and that no worktree holds is picked up rather than refused, and the worktree is cut from it instead of from `base`.",
  }),
  base: Schema.optionalKey(Schema.String).annotate({
    description:
      "Ref to branch from. Defaults to the first of origin/HEAD, origin/main, main, HEAD that resolves.",
  }),
  detached: Schema.optionalKey(Schema.Boolean).annotate({
    description:
      "Open the worktree on a detached HEAD at `base` without creating or checking out a branch.",
  }),
  dependsOn: Schema.optionalKey(
    Schema.Union([Schema.String, Schema.Int.check(Schema.isGreaterThanOrEqualTo(1))]),
  ).annotate({
    description:
      "Branch name or pull request number this work depends on. An unmerged dependency refuses a start whose base does not stack on its branch, unless allowUnmergedReason states why the work is independent. A merged dependency never blocks.",
  }),
  allowUnmergedReason: Schema.optionalKey(Schema.String).annotate({
    description:
      "Why this work is independent of an unmerged dependsOn dependency. Required to start without stacking on it or merging it first. Must not be blank.",
  }),
});

export const Remove = Schema.Struct({
  action: Schema.Literals(["remove"]).annotate({
    description: "Remove one worktree. Never the trunk worktree, never with force.",
  }),
  directory: Schema.String.annotate({
    description: "Absolute path, exactly as a previous listing reported it.",
  }),
});

export const Input = Schema.Union([List, Start, Remove]);

export const Action = Input;

export const Opened = Schema.Struct({
  status: Schema.Literals(["opened"]).annotate({
    description: "Created, branched, read back, and this session is now in it.",
  }),
  directory: Schema.String,
  branch: Schema.String,
  cut: Schema.String.annotate({
    description:
      "The ref the worktree was cut from. That is `base` for a new branch, and the branch itself when it was picked up.",
  }),
  head: Schema.String,
});

export const Unverified = Schema.Struct({
  status: Schema.Literals(["unverified"]),
  directory: Schema.String,
  problems: Schema.String.annotate({
    description: "Left intact, and this session has not moved.",
  }),
});

export const Rejected = Schema.Struct({
  status: Schema.Literals(["rejected"]),
  problems: Schema.String.annotate({ description: "Nothing was created." }),
});

const MovedTo = Schema.optionalKey(Schema.String).annotate({
  description: "Where this session was moved to, when this call moved it. Absent when it did not.",
});

export const Failed = Schema.Struct({
  status: Schema.Literals(["failed"]),
  problems: Schema.String,
  directory: Schema.optionalKey(Schema.String).annotate({
    description: "Present when something landed on disk.",
  }),
  moved: MovedTo,
});

export const Removed = Schema.Struct({
  status: Schema.Literals(["removed"]),
  directory: Schema.String,
  branch: Schema.optionalKey(Schema.String).annotate({
    description: "The branch that was kept.",
  }),
  moved: MovedTo,
});

export const AlreadyGone = Schema.Struct({
  status: Schema.Literals(["already-gone"]),
  directory: Schema.String,
  problems: Schema.optionalKey(Schema.String),
});

export const Output = Schema.Union([
  Schema.Struct({
    worktrees: Schema.Array(Row),
    counts: Counts,
    problems: Schema.optionalKey(Schema.String),
  }),
  Opened,
  Unverified,
  Rejected,
  Failed,
  Removed,
  AlreadyGone,
]);

export type OutputValue = typeof Output.Type;
export type StartInput = typeof Start.Type;
export type RemoveInput = typeof Remove.Type;

export const rejected = (problems: string): OutputValue => ({ status: "rejected", problems });

export type StartData = {
  readonly kind: "start";
  readonly input: Schema.Json;
  readonly sessionID: string | null;
  readonly directory: string;
  readonly branch: string;
  readonly cut: string;
  readonly detached: boolean;
  readonly expected: string;
};

export type Data =
  | StartData
  | { readonly kind: "answer"; readonly output: Schema.Json }
  | { readonly kind: "remove"; readonly result: Schema.Json }
  | { readonly kind: "list"; readonly repo: string };

export type BeginResult = Extract<Data, { readonly kind: "start" | "answer" }>;

export const encodeStart = Schema.encodeSync(Schema.toCodecJson(Start));
export const encodeOutput = Schema.encodeSync(Schema.toCodecJson(Output));
export const decodeOutput = Schema.decodeUnknownSync(Schema.toCodecJson(Output));
