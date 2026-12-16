/**
 * The composer footer: the one-line routing summary under a subagent's
 * prompt, and the line builder behind it. Pure rendering, shared by every
 * composer that shows it.
 */
import type { Plugin } from "@opencode/plugin/tui";
import type { JSX } from "@opentui/solid";
import {
  type ProfileAttachment,
  profileAttachmentsOf,
} from "../../tools/definitions/routing/index.ts";
import { h, show } from "../render.ts";
import { effortDots, normalizeCost, type Resolution } from "./data.ts";

const subagentProfileIndex = (
  profiles: ReadonlyArray<{ readonly name: string; readonly agent: string }>,
  resolutions: ReadonlyArray<Resolution>,
  attachment: ProfileAttachment,
): number | undefined => {
  const exact = resolutions.findIndex(
    (one, at) => one.profile === attachment.profile && profiles[at]?.agent === attachment.agent,
  );
  if (exact !== -1) return exact;
  const byName = resolutions.findIndex((one) => one.profile === attachment.profile);
  return byName === -1 ? undefined : byName;
};

export const subagentLine = (input: {
  readonly session:
    | {
        readonly parentID?: string | null;
        readonly agent?: string;
        readonly metadata?: unknown;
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
  const attachment = profileAttachmentsOf(input.session.metadata)[0];
  if (attachment === undefined) return `⚠ no profile · ${input.session.agent ?? "subagent"}`;
  const index = subagentProfileIndex(input.profiles, input.resolutions, attachment);
  const row = index === undefined ? undefined : input.resolutions[index];
  // A profile that did not resolve has no model to show. Reporting the model
  // the child inherited would name the parent's choice as this profile's.
  if (row?.problem !== undefined) return "Error";
  const ref = attachment.ref;
  const matched = row?.ref === ref;
  const aliasText = matched ? (row?.alias ?? ref) : ref;
  const dots = effortDots(matched ? row?.rung : input.session.model?.variant);
  const normalizedCost = normalizeCost(row?.cost);
  const cost = normalizedCost !== undefined && matched ? `, ${normalizedCost}` : "";
  return `${attachment.profile} ${aliasText} ${dots}${cost}`;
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
