import type { Tool } from "@opencode/plugin/effect";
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

export const Input = Schema.Struct({
  action: Schema.optionalKey(Schema.Literals(["file", "dry-run", "search", "labels"])).annotate({
    description:
      'Defaults to "file". "dry-run" renders without creating. "search" finds tracker issues. "labels" lists the labels that exist.',
  }),
  repo: Schema.optionalKey(Schema.String).annotate({
    description:
      "For search or labels: GitHub owner/name or GitLab group/namespace/project. For file or dry-run: GitHub owner/name. Defaults to the origin remote.",
  }),
  cwd: Schema.optionalKey(Schema.String).annotate({
    description: "Repository directory. Defaults to the calling session's directory.",
  }),
  source: Schema.optionalKey(
    Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(32)),
  ).annotate({
    description:
      'Agent or audit that files the finding. Defaults to "nocturna". Sets the title prefix, source label, dedup marker, and artifact folder.',
  }),
  query: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(500))).annotate({
    description: 'Search text for action "search": a package, symbol, or error phrase.',
  }),
  state: Schema.optionalKey(Schema.Literals(["open", "closed", "all"])).annotate({
    description: 'Issue state for action "search". Defaults to "all".',
  }),
  limit: Schema.optionalKey(
    Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 100 })),
  ).annotate({
    description:
      'Rows to return for "search" or "labels". Defaults to 30 for search and 100 for labels.',
  }),
  issues: Schema.optionalKey(Schema.Array(Finding)).annotate({
    description:
      'Findings to file for "file" or "dry-run". The tool drops duplicate keys, files at most five issues per call, and skips a key already present in an open or closed issue for the same source.',
  }),
});

export type Fields = typeof Input.Type;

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

export const Output = Schema.Union([FileOutput, SearchOutput, LabelOutput]);

export type FileOutput = typeof FileOutput.Type;
export type SearchRow = typeof SearchRow.Type;
export type SearchOutput = typeof SearchOutput.Type;
export type LabelRow = typeof LabelRow.Type;
export type LabelOutput = typeof LabelOutput.Type;
export type Output = typeof Output.Type;

export type Info = Tool.Info<typeof Input, typeof Output>;

export const DESCRIPTION = `File deduplicated agent findings as GitHub issues, or search issues and list labels across GitHub and GitLab.
Action "file" renders and creates up to five findings for the calling source, ensures the source and severity labels, and skips any key already present. Action "dry-run" renders without creating. Action "search" queries the origin tracker and returns number, title, state, labels, and URL. Action "labels" lists the labels so callers pick a type and a topic without inventing one. Search and labels read the forge from the origin remote.`;
