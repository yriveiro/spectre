import type { Plan } from "./document";
import {
  type Diagnostic,
  type DiagnosticCode,
  diagnostic,
  fail,
  type Outcome,
  problem,
  succeed,
} from "./problem";
import { designViolations } from "./render/design";
import {
  bytesOf,
  deadAnchors,
  externalLoads,
  hasDoctype,
  outboundLinks,
  titleOf,
  unsafeLinks,
} from "./render/html";

/**
 * The single validation gate. A plan and its file map go in; either a sealed
 * `VerifiedArtifact` with a receipt comes out, or a Problem whose diagnostics
 * are ordered by check priority. No producer repeats these checks.
 */

export const DESIGN_ADVISORY_RULES = new Set<string>([
  "design-system/raw-color",
  "design-system/undefined-token",
  "design-system/one-voice",
  "design-system/legibility-floor",
  "design-system/duplicate-id",
  "design-system/control-label",
  "canvas/rfc-link",
]);

const DESIGN_PREFIX = "the page breaks the Spectre canvas design system";

const asCode = (rule: string): DiagnosticCode => rule as DiagnosticCode;

export type RuleName =
  | "entry"
  | "doctype"
  | "title"
  | "design-system"
  | "unsafe-link"
  | "asset-missing"
  | "asset-remote"
  | "dead-anchor"
  | "outbound-link";

export type AttachedAsset = string;

export type Receipt = {
  readonly checked: ReadonlyArray<RuleName>;
  readonly attached: ReadonlyArray<AttachedAsset>;
  readonly warnings: ReadonlyArray<Diagnostic>;
  readonly bytes: number;
};

export type Artifact = {
  readonly title: string;
  readonly entry: "index.html";
  readonly files: Readonly<Record<string, string>>;
  readonly warnings: ReadonlyArray<Diagnostic>;
  readonly receipt: Receipt;
};

const verified: unique symbol = Symbol("spectre.canvas.verified");

/** Only `verifyPlan` can mint this proof; delivery accepts nothing else. */
export type VerifiedArtifact = Artifact & { readonly [verified]: true };

export type VerifyOptions = {
  /** Asset attachment notices (d3 and kit warnings) included in the receipt. */
  readonly notices?: ReadonlyArray<Diagnostic>;
  /** Demands actually attached, recorded on the receipt. */
  readonly attached?: ReadonlyArray<AttachedAsset>;
};

const designErrors = (html: string): ReadonlyArray<Diagnostic> => {
  const violations = designViolations(html);
  if (violations.length === 0) return [];
  const shown = violations.slice(0, 4);
  return shown.map((one, index) => {
    const label = `[${one.rule}] ${one.message}`;
    const more =
      index === shown.length - 1 && violations.length > shown.length
        ? ` (+${violations.length - shown.length} more)`
        : "";
    return diagnostic(
      asCode(one.rule),
      index === 0 ? `${DESIGN_PREFIX}: ${label}${more}` : `${label}${more}`,
    );
  });
};

const rawDesignWarnings = (html: string): ReadonlyArray<Diagnostic> =>
  designViolations(html)
    .filter((one) => DESIGN_ADVISORY_RULES.has(one.rule))
    .map((one) => diagnostic(asCode(one.rule), `${one.rule}: ${one.message}`));

const failure = (errors: ReadonlyArray<Diagnostic>): Outcome<never> | undefined => {
  const first = errors[0];
  if (first === undefined) return undefined;
  return fail(problem(first, ...errors.slice(1)));
};

const verifyDesigned = (
  plan: Extract<Plan, { mode: "designed" }>,
  html: string,
  files: Readonly<Record<string, string>>,
  notices: ReadonlyArray<Diagnostic>,
): Outcome<VerifiedArtifact> => {
  const errors: Array<Diagnostic> = [];
  errors.push(...designErrors(html));

  const loads = externalLoads(html, files);
  for (const one of loads)
    errors.push(
      diagnostic(
        one.kind === "missing" ? "canvas/asset-missing" : "canvas/asset-remote",
        `the generated page loads an external asset: ${one.target}`,
      ),
    );

  const unsafe = unsafeLinks(html);
  if (unsafe.length > 0)
    errors.push(
      diagnostic(
        "canvas/unsafe-link",
        `the generated page has an unsafe link: ${unsafe.join(", ")}`,
      ),
    );

  for (const anchor of deadAnchors(html))
    errors.push(
      diagnostic("canvas/dead-anchor", `the generated page has a dead in-page anchor: #${anchor}`),
    );

  const refused = failure(errors);
  if (refused !== undefined) return refused;

  const warnings: Array<Diagnostic> = [
    ...plan.warnings,
    ...notices,
    ...outboundLinks(html).map((link) =>
      diagnostic("canvas/outbound-link", `outbound link stays a dependency: ${link}`),
    ),
  ];

  const checked: ReadonlyArray<RuleName> = [
    "entry",
    "doctype",
    "title",
    "design-system",
    "unsafe-link",
    "asset-missing",
    "asset-remote",
    "dead-anchor",
    "outbound-link",
  ];
  const receipt: Receipt = {
    checked,
    attached: [],
    warnings,
    bytes: bytesOf(files),
  };
  const artifact: VerifiedArtifact = {
    title: plan.title,
    entry: "index.html",
    files,
    warnings,
    receipt,
    [verified]: true,
  } as VerifiedArtifact;
  return succeed(artifact);
};

const verifyRaw = (
  plan: Extract<Plan, { frame: "raw" }>,
  html: string,
  files: Readonly<Record<string, string>>,
  notices: ReadonlyArray<Diagnostic>,
): Outcome<VerifiedArtifact> => {
  const warnings: Array<Diagnostic> = [...plan.warnings];
  const errors: Array<Diagnostic> = [];

  if (!hasDoctype(html))
    warnings.push(
      diagnostic(
        "canvas/doctype",
        "the page has no <!doctype>, so the browser may render it in quirks mode",
      ),
    );
  if (titleOf(html) === undefined)
    warnings.push(
      diagnostic(
        "canvas/title",
        "the page has no <title>; the artifact title is separate, but the document itself has no title",
      ),
    );
  warnings.push(...rawDesignWarnings(html));

  const unsafe = unsafeLinks(html);
  if (unsafe.length > 0)
    errors.push(
      diagnostic("canvas/unsafe-link", `the page has an unsafe link: ${unsafe.join(", ")}`),
    );

  warnings.push(...notices);

  const loads = externalLoads(html, files);
  const missing = loads.filter((one) => one.kind === "missing");
  if (missing.length > 0)
    errors.push(
      diagnostic(
        "canvas/asset-missing",
        `the page loads a file that is not in the artifact: ${missing.map((one) => one.target).join(", ")}`,
      ),
    );
  for (const one of loads)
    if (one.kind === "remote")
      warnings.push(
        diagnostic(
          "canvas/asset-remote",
          `external load stays a dependency of the page: ${one.target}`,
        ),
      );
  for (const anchor of deadAnchors(html))
    warnings.push(diagnostic("canvas/dead-anchor", `in-page anchor has no target: #${anchor}`));
  for (const link of outboundLinks(html))
    warnings.push(
      diagnostic("canvas/outbound-link", `outbound link navigates the artifact frame: ${link}`),
    );

  const refused = failure(errors);
  if (refused !== undefined) return refused;

  const checked: ReadonlyArray<RuleName> = [
    "entry",
    "doctype",
    "title",
    "design-system",
    "unsafe-link",
    "asset-missing",
    "asset-remote",
    "dead-anchor",
    "outbound-link",
  ];
  const receipt: Receipt = {
    checked,
    attached: [],
    warnings,
    bytes: bytesOf(files),
  };
  const artifact: VerifiedArtifact = {
    title: plan.title,
    entry: "index.html",
    files,
    warnings,
    receipt,
    [verified]: true,
  } as VerifiedArtifact;
  return succeed(artifact);
};

/**
 * Validate a rendered plan against its complete file map and seal the result.
 * Pure: no filesystem, process, or clock access.
 */
export const verifyPlan = (
  plan: Plan,
  files: Readonly<Record<string, string>>,
  options: VerifyOptions = {},
): Outcome<VerifiedArtifact> => {
  const html = files["index.html"];
  if (html === undefined) {
    return fail(
      problem(
        diagnostic("canvas/asset-missing", "the artifact file map has no index.html entry", {
          repair: "render the plan before calling verify",
        }),
      ),
    );
  }
  const notices = options.notices ?? [];
  const result =
    plan.frame === "raw"
      ? verifyRaw(plan, html, files, notices)
      : verifyDesigned(plan, html, files, notices);
  if (result._tag === "Failure" || options.attached === undefined) return result;
  return succeed({
    ...result.success,
    receipt: { ...result.success.receipt, attached: options.attached },
  });
};
