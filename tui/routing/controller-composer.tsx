/**
 * The composer footer: the one-line routing summary under a subagent's
 * prompt, and the line builder behind it. Pure rendering, shared by every
 * composer that shows it.
 */
import type { Plugin } from "@opencode/plugin/tui";
import type { JSX } from "@opentui/solid";
import { h, show } from "../render.ts";
import { effortDots, normalizeCost, type Resolution } from "./data.ts";

const sessionModelRef = (
  model:
    | { readonly providerID: string; readonly id: string; readonly variant?: string }
    | undefined,
): string | undefined => {
  if (model === undefined) return undefined;
  return model.variant === undefined
    ? `${model.providerID}/${model.id}`
    : `${model.providerID}/${model.id}#${model.variant}`;
};

const subagentProfileIndex = (
  profiles: ReadonlyArray<{ readonly name: string; readonly agent: string }>,
  resolutions: ReadonlyArray<Resolution>,
  sessionRef: string | undefined,
  agent: string | undefined,
): number | undefined => {
  if (sessionRef !== undefined) {
    const exact = resolutions.findIndex(
      (one, at) => one.ref === sessionRef && profiles[at]?.agent === agent,
    );
    if (exact !== -1) return exact;
    const byRef = resolutions.findIndex((one) => one.ref === sessionRef);
    if (byRef !== -1) return byRef;
  }
  const byAgent = profiles.findIndex((one) => one.agent === agent);
  return byAgent === -1 ? undefined : byAgent;
};

export const subagentLine = (input: {
  readonly session:
    | {
        readonly parentID?: string | null;
        readonly agent?: string;
        readonly model?: {
          readonly providerID: string;
          readonly id: string;
          readonly variant?: string;
        };
      }
    | undefined;
  readonly profiles: ReadonlyArray<{ readonly name: string; readonly agent: string }>;
  readonly resolutions: ReadonlyArray<Resolution>;
}): string | undefined => {
  if (!input.session?.parentID) return undefined;
  const sessionRef = sessionModelRef(input.session.model);
  const index = subagentProfileIndex(
    input.profiles,
    input.resolutions,
    sessionRef,
    input.session.agent,
  );
  const row = index === undefined ? undefined : input.resolutions[index];
  // A profile that did not resolve has no model to show. Reporting the model
  // the child inherited would name the parent's choice as this profile's.
  if (row?.problem !== undefined) return "Error";
  const ref = sessionRef ?? row?.ref;
  if (ref === undefined) return undefined;

  const name =
    (index === undefined ? undefined : input.profiles[index]?.name) ??
    input.session.agent ??
    "subagent";
  const matched = row?.ref === ref;
  const aliasText = matched ? (row?.alias ?? ref) : ref;
  const dots = matched ? effortDots(row?.rung) : effortDots(input.session.model?.variant);
  const normalizedCost = normalizeCost(row?.cost);
  const cost = normalizedCost !== undefined && matched ? `, ${normalizedCost}` : "";
  return `${name} ${aliasText} ${dots}${cost}`;
};

export const subagentFooter = (input: {
  readonly theme: Plugin.Context["theme"];
  readonly line: () => string | undefined;
}): JSX.Element =>
  show(
    () => input.line() !== undefined,
    () =>
      h(
        "box",
        { flexDirection: "row", gap: 1, paddingLeft: 3, paddingRight: 3 },
        h("text", { fg: input.theme.text.faint }, "Routing"),
        h("text", { fg: input.theme.text.base }, () => input.line() ?? ""),
      ),
  );
