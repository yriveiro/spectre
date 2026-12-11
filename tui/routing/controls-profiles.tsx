/**
 * The profile controls: the profile detail modal and the picker that
 * removes a custom profile. One cluster, so the detail view and the removal
 * flow cannot drift apart.
 */
import { usePlugin } from "@opencode/plugin/tui";
import type { Dialog, DialogSelectOption } from "@opencode/plugin/tui/context";
import { type KeyEvent, TextAttributes } from "@opentui/core";
import type { JSX } from "@opentui/solid";
import { isDefaultProfile } from "../../tools/definitions/routing/index.ts";
import { bindKeyboard, field, h, palette, show } from "../render.ts";
import { type Edit, matches } from "./controls.tsx";
import { refOf, rungsOf, selectedModelFor } from "./controls-models.tsx";
import {
  type Draft,
  findCatalogModel,
  isProfileEnabled,
  type Model,
  normalizeCost,
  type Profile,
  type Resolution,
  usableDraft,
} from "./data.ts";

export const profileInfoModal = (input: {
  readonly profile: Profile;
  readonly resolution: Resolution | undefined;
  readonly draft: Draft;
  readonly models: ReadonlyArray<Model>;
  readonly onClose: () => void;
}): JSX.Element => {
  const context = usePlugin();
  const dialogTheme =
    typeof context.theme.surface === "function" ? context.theme.surface("dialog") : context.theme;
  const colors = palette(context.theme, dialogTheme);
  const { profile, resolution } = input;
  const selected = selectedModelFor(input.draft, input.models, profile);
  const effortText =
    profile.effort ?? (profile.pinned !== undefined ? `Pinned to ${profile.pinned}` : "Not set");
  const modelText =
    resolution?.ref ??
    (selected?.model !== undefined ? refOf(selected.model) : (selected?.ref ?? "Unresolved"));
  const crosscheckConfig =
    profile.crosscheck === undefined
      ? "None"
      : (profile.crosscheck.effort ?? profile.effort ?? "default");
  const costText = normalizeCost(resolution?.cost) ?? "-";

  bindKeyboard(context.renderer, (event: KeyEvent) => {
    const key = event.name || event.sequence || "";
    if (key === "escape" || key === "return" || key === "enter" || key === "i") {
      event.preventDefault();
      event.stopPropagation();
      input.onClose();
    }
  });

  return h(
    "box",
    {
      flexDirection: "column",
      width: "100%",
      height: "100%",
      border: true,
      borderStyle: "rounded",
      borderColor: colors.borderOuter,
      backgroundColor: colors.modalBg,
    },
    h(
      "box",
      {
        flexDirection: "column",
        flexShrink: 0,
        paddingLeft: 3,
        paddingRight: 3,
        paddingTop: 1,
        paddingBottom: 1,
        border: ["bottom"],
        borderColor: colors.border,
      },
      h(
        "box",
        {
          flexDirection: "row",
          justifyContent: "space-between",
          width: "100%",
          paddingBottom: 1,
        },
        h(
          "text",
          { fg: colors.cyan, attributes: TextAttributes.BOLD },
          `Profile "${profile.name}"`,
        ),
        h("text", { fg: colors.teal, onMouseUp: input.onClose }, "Esc"),
      ),
      h(
        "box",
        {
          flexDirection: "row",
          justifyContent: "space-between",
          width: "100%",
          paddingBottom: 1,
        },
        field(dialogTheme, "Effort", () => effortText),
        field(dialogTheme, "Agent", () => profile.agent),
      ),
      h(
        "box",
        {
          flexDirection: "row",
          justifyContent: "space-between",
          width: "100%",
          paddingBottom: 1,
        },
        field(dialogTheme, "Selected model", () => modelText),
        field(dialogTheme, "Cost", () => costText),
      ),
      field(dialogTheme, "Crosscheck", () => {
        if (resolution?.crosscheck === undefined) return crosscheckConfig;
        const cost = normalizeCost(resolution.crosscheckCost);
        const spend = `${crosscheckConfig} → ${resolution.crosscheck}`;
        return cost === undefined ? spend : `${spend} · ${cost}`;
      }),
    ),
    h(
      "scrollbox",
      {
        width: "100%",
        flexGrow: 1,
        flexShrink: 1,
        minHeight: 0,
        paddingLeft: 3,
        paddingRight: 3,
        paddingTop: 1,
        paddingBottom: 1,
        contentOptions: { flexDirection: "column", gap: 1, width: "100%" },
        focused: () => false,
      },
      h(
        "box",
        {
          flexDirection: "column",
          border: true,
          borderStyle: "rounded",
          borderColor: colors.border,
          backgroundColor: colors.insetBg,
          paddingLeft: 2,
          paddingRight: 2,
          paddingTop: 1,
          paddingBottom: 1,
          gap: 1,
        },
        h("text", { fg: colors.blue, attributes: TextAttributes.BOLD }, "When to use (match)"),
        h(
          "text",
          { fg: colors.text, wrapMode: "word" },
          profile.match ?? "No match rule configured for this profile.",
        ),
      ),
      h(
        "box",
        {
          flexDirection: "column",
          border: true,
          borderStyle: "rounded",
          borderColor: colors.border,
          backgroundColor: colors.insetBg,
          paddingLeft: 2,
          paddingRight: 2,
          paddingTop: 1,
          paddingBottom: 1,
          gap: 1,
        },
        h("text", { fg: colors.blue, attributes: TextAttributes.BOLD }, "Why (rationale)"),
        h(
          "text",
          { fg: colors.muted, wrapMode: "word" },
          profile.why ?? "No rationale recorded for this profile.",
        ),
      ),
      show(
        () => resolution?.problem !== undefined,
        () =>
          h(
            "box",
            {
              flexDirection: "column",
              border: true,
              borderStyle: "rounded",
              borderColor: colors.warning,
              paddingLeft: 2,
              paddingRight: 2,
              paddingTop: 1,
              paddingBottom: 1,
            },
            h("text", { fg: colors.warning, wrapMode: "word" }, resolution?.problem ?? ""),
          ),
      ),
    ),
    h(
      "box",
      {
        flexDirection: "row",
        justifyContent: "space-between",
        flexShrink: 0,
        backgroundColor: colors.insetBg,
        border: ["top"],
        borderColor: colors.border,
        paddingLeft: 3,
        paddingRight: 3,
        paddingTop: 1,
        paddingBottom: 1,
      },
      h(
        "text",
        { fg: colors.text, attributes: TextAttributes.BOLD, onMouseUp: input.onClose },
        "i / Enter ",
        h("span", { style: { fg: colors.muted } }, "Return to profiles"),
      ),
      h(
        "text",
        { fg: colors.text, attributes: TextAttributes.BOLD, onMouseUp: input.onClose },
        "Esc ",
        h("span", { style: { fg: colors.muted } }, "Close"),
      ),
    ),
  );
};

export const profileInfo = async (input: {
  readonly dialog: Dialog;
  readonly profile: Profile;
  readonly resolution: Resolution | undefined;
  readonly draft: Draft;
  readonly models: ReadonlyArray<Model>;
}): Promise<undefined> =>
  new Promise<undefined>((resolve) => {
    let settled = false;
    const finish = (): void => {
      if (settled) return;
      settled = true;
      resolve(undefined);
    };

    input.dialog.show(
      () =>
        profileInfoModal({
          profile: input.profile,
          resolution: input.resolution,
          draft: input.draft,
          models: input.models,
          onClose: finish,
        }),
      finish,
    );
    input.dialog.set({ size: "large", centered: true });
  });

export const removeProfilePicker = async (input: {
  readonly dialog: Dialog;
  readonly draft: Draft;
}): Promise<Edit | undefined> => {
  const custom = input.draft.profiles.filter((one) => !isDefaultProfile(one.name));
  if (custom.length === 0) return undefined;

  const options: Array<DialogSelectOption<string>> = custom.map((profile) => ({
    title: profile.name,
    value: profile.name,
    description: profile.match ?? profile.why ?? `Effort: ${profile.effort ?? "-"}`,
    footer: isProfileEnabled(profile) ? "Enabled" : "Disabled",
  }));

  const pending = input.dialog.select({
    title: "Remove a custom profile",
    placeholder: "Search custom profiles",
    options,
    search: matches,
  });
  input.dialog.set({ size: "large", centered: true });
  const chosen = await pending;
  if (chosen === undefined) return undefined;

  return { kind: "remove-profile", profile: chosen };
};
