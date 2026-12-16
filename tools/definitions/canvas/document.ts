import type { AssetDemand } from "./assets";
import type { Diagnostic } from "./problem";
import { documentShell, TOKEN_CSS } from "./render/design";
import type { Heading } from "./render/markdown";
import { document as canvasDocument } from "./render/shell";

/**
 * The typed document plan every producer builds before the gate. The frame
 * chooses how the page is assembled: `canvas` wraps the body in the shared
 * designed shell, `bare` uses the bare document shell with its own styles,
 * head, and scripts, and `raw` publishes authored HTML verbatim under the
 * freeform page policy. Mode is derived from frame so "raw but designed"
 * cannot be constructed.
 */

export type Css = string;
export type HeadHtml = string;
export type BrowserScript = string;

export type CanvasPlan = {
  readonly frame: "canvas";
  readonly mode: "designed";
  readonly title: string;
  readonly body: string;
  readonly toc: ReadonlyArray<Heading>;
  readonly warnings: ReadonlyArray<Diagnostic>;
  readonly demands: ReadonlyArray<AssetDemand>;
  readonly styles: ReadonlyArray<Css>;
};

export type BarePlan = {
  readonly frame: "bare";
  readonly mode: "designed";
  readonly title: string;
  readonly body: string;
  readonly styles: ReadonlyArray<Css>;
  readonly head: ReadonlyArray<HeadHtml>;
  readonly scripts: ReadonlyArray<BrowserScript>;
  readonly warnings: ReadonlyArray<Diagnostic>;
  readonly demands: ReadonlyArray<AssetDemand>;
};

export type RawPlan = {
  readonly frame: "raw";
  readonly mode: "freeform";
  readonly title: string;
  readonly html: string;
  readonly warnings: ReadonlyArray<Diagnostic>;
  readonly demands: ReadonlyArray<AssetDemand>;
};

export type Plan = CanvasPlan | BarePlan | RawPlan;

export type CanvasPlanInput = {
  readonly title: string;
  readonly body: string;
  readonly toc?: ReadonlyArray<Heading>;
  readonly warnings?: ReadonlyArray<Diagnostic>;
  readonly demands?: ReadonlyArray<AssetDemand>;
  readonly styles?: ReadonlyArray<Css>;
};

export const canvasPlan = ({
  title,
  body,
  toc = [],
  warnings = [],
  demands = [],
  styles = [],
}: CanvasPlanInput): CanvasPlan => ({
  frame: "canvas",
  mode: "designed",
  title,
  body,
  toc,
  warnings,
  demands,
  styles,
});

export type BarePlanInput = {
  readonly title: string;
  readonly body: string;
  readonly styles: ReadonlyArray<Css>;
  readonly head?: ReadonlyArray<HeadHtml>;
  readonly scripts?: ReadonlyArray<BrowserScript>;
  readonly warnings?: ReadonlyArray<Diagnostic>;
  readonly demands?: ReadonlyArray<AssetDemand>;
};

export const barePlan = ({
  title,
  body,
  styles,
  head = [],
  scripts = [],
  warnings = [],
  demands = [],
}: BarePlanInput): BarePlan => ({
  frame: "bare",
  mode: "designed",
  title,
  body,
  styles,
  head,
  scripts,
  warnings,
  demands,
});

export type RawPlanInput = {
  readonly title: string;
  readonly html: string;
  readonly warnings?: ReadonlyArray<Diagnostic>;
  readonly demands?: ReadonlyArray<AssetDemand>;
};

export const rawPlan = ({ title, html, warnings = [], demands = [] }: RawPlanInput): RawPlan => ({
  frame: "raw",
  mode: "freeform",
  title,
  html,
  warnings,
  demands,
});

/** Render a plan to the entry document. Pure and deterministic by design. */
export const renderPlan = (plan: Plan): string => {
  switch (plan.frame) {
    case "canvas":
      return canvasDocument({
        title: plan.title,
        body: plan.body,
        toc: plan.toc,
        styles: plan.styles,
      });
    case "bare":
      return renderBare(plan);
    case "raw":
      return plan.html;
    default: {
      const _exhaustive: never = plan;
      return _exhaustive;
    }
  }
};

const renderBare = (plan: BarePlan): string => {
  const styles = plan.styles.length === 0 ? "" : `${TOKEN_CSS}\n${plan.styles.join("\n")}`;
  const head = plan.head.join("\n");
  const scripts = plan.scripts.map((one) => `<script>${one}</script>`).join("\n");
  return documentShell({
    title: plan.title,
    styles,
    body: plan.body,
    ...(head === "" ? {} : { head }),
    ...(scripts === "" ? {} : { scripts }),
  });
};
