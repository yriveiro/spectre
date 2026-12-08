import type { Tool } from "@opencode/plugin/effect";
import { Schema } from "effect";

export const CATEGORIES = ["tooling", "host", "playbook", "principle", "workaround"] as const;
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
      "One line naming the defect. The tool adds the [nocturna] prefix and caps it at 72 characters.",
  }),
  severity: Schema.Literals(SEVERITIES).annotate({
    description:
      "high = a rule is dropped, the host contract is wrong, or measured repeated waste. medium = recurring waste with a concrete fix. Low findings are not filed.",
  }),
  category: Schema.Literals(CATEGORIES).annotate({
    description:
      "The Nocturna finding class: tooling, host contract, playbook, principle, or repeated workaround.",
  }),
  symptom: Text(
    "The observed failure or waste, with token, retry, or error counts. No session IDs or local paths.",
  ),
  rootCause: Text(
    "The exact repo-relative file path, symbol, tool schema, hook, or SKILL.md rule responsible.",
  ),
  fix: Text("The concrete change that fixes the root cause."),
  evidence: Schema.optional(
    Schema.Array(Schema.String.check(Schema.isMaxLength(1_000))).annotate({
      description:
        "Optional measurements or source references. No session IDs, local paths, or transcript excerpts.",
    }),
  ),
});

export const Input = Schema.Struct({
  action: Schema.optional(Schema.Literals(["file", "dry-run"])).annotate({
    description:
      'Defaults to "file". "dry-run" renders the selected issues and writes the audit artifact without calling gh issue create.',
  }),
  repo: Schema.optional(Schema.String).annotate({
    description: "GitHub repository as owner/name. Defaults to the repository at cwd.",
  }),
  cwd: Schema.optional(Schema.String).annotate({
    description: "Repository directory. Defaults to the calling session's directory.",
  }),
  issues: Schema.Array(Finding).annotate({
    description:
      "Findings to file. The tool drops duplicate keys, files at most five issues per call, and skips a key already present in an open or closed nocturna issue.",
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

export const Output = Schema.Struct({
  status: Schema.Literals(["filed", "dry-run"]),
  repo: Schema.String,
  created: Schema.Array(Created),
  skipped: Schema.Array(Skipped),
  rendered: Schema.optional(Schema.Array(Rendered)),
  artifact: Schema.optional(Schema.String),
  problems: Schema.optional(Schema.String),
});

export type Output = typeof Output.Type;

export type Info = Tool.Info<typeof Input, typeof Output>;

export const DESCRIPTION = `File deduplicated GitHub issues from Nocturna audit findings, with labels, a cap, and an audit artifact.
Each finding carries a stable key, severity, category, symptom, root cause, and fix. The tool ensures the nocturna and severity labels, skips any issue whose body carries the same nocturna-key marker (open or closed), caps a run at five issues, and writes the full findings array under ~/.local/share/spectre/nocturna/findings. Action "dry-run" renders the selected issues without creating them. Session IDs and absolute home paths are redacted before anything reaches GitHub.`;
