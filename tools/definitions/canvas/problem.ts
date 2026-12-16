/**
 * The one failure vocabulary for the canvas subsystem. A refusal carries
 * ordered diagnostics; each diagnostic keeps its own stable code, the
 * user-facing sentence, and optional location and repair hints. `problem` on
 * the wire is the first diagnostic's message so the model reads the primary
 * refusal first.
 */

export type DesignSystemRule =
  | "doctype"
  | "lang"
  | "marker"
  | "viewport"
  | "title"
  | "style-block"
  | "token-block"
  | "unknown-token"
  | "drifted-token"
  | "missing-token"
  | "theme-parity"
  | "contrast"
  | "raw-color"
  | "undefined-token"
  | "one-voice"
  | "legibility-floor"
  | "duplicate-id"
  | "control-label";

export type DiagnosticCode =
  | `design-system/${DesignSystemRule}`
  | "canvas/id"
  | "canvas/empty"
  | "canvas/doctype"
  | "canvas/title"
  | "canvas/evidence-missing"
  | "canvas/evidence-invalid"
  | "canvas/artifact-unavailable"
  | "canvas/artifact-failed"
  | "canvas/artifact-read"
  | "canvas/state-missing"
  | "canvas/state-invalid"
  | "canvas/patch-target"
  | "canvas/patch-index"
  | "canvas/patch-empty"
  | "canvas/patch-kind"
  | "canvas/patch-heading"
  | "canvas/patch-last-section"
  | "canvas/permission"
  | "canvas/nocturna"
  | "canvas/session-update-provider"
  | "canvas/rfc-link"
  | "canvas/asset-missing"
  | "canvas/asset-remote"
  | "canvas/asset-attached"
  | "canvas/unsafe-link"
  | "canvas/dead-anchor"
  | "canvas/outbound-link"
  | "canvas/d3-unavailable"
  | "canvas/markdown"
  | "canvas/mermaid"
  | "canvas/mermaid-placeholder"
  | "canvas/report-h1"
  | "canvas/citation-missing"
  | "canvas/citation-line"
  | "canvas/citation-symbol"
  | "canvas/citation-markdown"
  | "canvas/board-evidence"
  | "canvas/board-goal"
  | "canvas/board-ripwire"
  | "canvas/board-section"
  | "canvas/board-key"
  | "canvas/review"
  | "canvas/layout"
  | "canvas/layout-block"
  | "canvas/brain-unavailable"
  | "canvas/brain-focus"
  | "canvas/brain-body"
  | "canvas/session-unavailable"
  | "canvas/session-partial"
  | "canvas/pr-evidence"
  | "canvas/pr-review"
  | "canvas/pr-risk"
  | "diff/target"
  | "diff/ref"
  | "diff/tool"
  | "diff/parse"
  | "diff/io"
  | "diff/refused"
  | "pr/unknown-path"
  | "pr/duplicate-path"
  | "pr/unreadable-path"
  | "pr/line-range"
  | "pr/blank-source"
  | "pr/unknown-side"
  | "pr/risk-verdict"
  | "pr/summary"
  | "patch/kind-mismatch"
  | "patch/index"
  | "patch/target"
  | "patch/empty"
  | "patch/heading-not-found"
  | "patch/last-section"
  | "patch/state-missing"
  | "patch/state-invalid"
  | "patch/apply";

export type DiagnosticLocation =
  | string
  | {
      readonly file?: string;
      readonly line?: number;
    };

export type DiagnosticOptions = {
  readonly at?: DiagnosticLocation;
  readonly repair?: string;
};

export type Diagnostic = {
  readonly code: DiagnosticCode;
  readonly message: string;
  readonly at?: DiagnosticLocation;
  readonly repair?: string;
};

export type Problem = {
  readonly diagnostics: readonly [Diagnostic, ...Diagnostic[]];
};

/** Result of an operation whose failure is a structured Problem. */
export type Outcome<A> =
  | { readonly _tag: "Success"; readonly success: A }
  | { readonly _tag: "Failure"; readonly failure: Problem };

export const diagnostic = (
  code: DiagnosticCode,
  message: string,
  options: DiagnosticOptions = {},
): Diagnostic => ({
  code,
  message,
  ...(options.at === undefined ? {} : { at: options.at }),
  ...(options.repair === undefined ? {} : { repair: options.repair }),
});

export const problem = (first: Diagnostic, ...rest: ReadonlyArray<Diagnostic>): Problem => ({
  diagnostics: [first, ...rest],
});

/**
 * Flatten a problem for display or logging. Existing sentences stay verbatim;
 * repairs stay on the diagnostics so callers can render them separately.
 */
export const problemMessage = (failure: Problem): string =>
  failure.diagnostics.map((one) => one.message).join("; ");

export const succeed = <A>(value: A): Outcome<A> => ({ _tag: "Success", success: value });

export const fail = (failure: Problem | Diagnostic): Outcome<never> => ({
  _tag: "Failure",
  failure: "diagnostics" in failure ? failure : problem(failure),
});

export const failureOf = (diagnosticOrProblem: Diagnostic | Problem): Outcome<never> =>
  fail(diagnosticOrProblem);

/** The wire `problem` string: the first diagnostic's message. */
export const primaryMessage = (failure: Problem): string => failure.diagnostics[0].message;
