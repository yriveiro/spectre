/**
 * The effort controls: the effort options for one profile, the effort modal
 * that lists them, and the picker that opens it. One cluster, so the modal
 * and its options cannot drift apart.
 */
import { usePlugin } from "@opencode/plugin/tui";
import type { Dialog, DialogSelectOption } from "@opencode/plugin/tui/context";
import { TextAttributes } from "@opentui/core";
import type { JSX } from "@opentui/solid";
import { KNOWN_ORDER } from "../../tools/definitions/routing/index.ts";
import { h, palette } from "../render.ts";
import type { Edit } from "./controls.tsx";
import { costLabelOf, refOf, rungsOf, selectedModelFor } from "./controls-models.tsx";

export const matches = (
  query: string,
  options: readonly DialogSelectOption<string>[],
): readonly DialogSelectOption<string>[] => {
  const needle = query.trim().toLowerCase();
  if (needle === "") return options;
  return options.filter((one) =>
    `${one.title} ${one.description ?? ""} ${one.category ?? ""}`.toLowerCase().includes(needle),
  );
};
import type { Draft, Model, Profile } from "./data.ts";
import { findCatalogModel, usableDraft } from "./data.ts";
import { listModal } from "./list-modal.tsx";

export type EffortOptionRow = {
  readonly name: string;
  /** The effort the row sets. `undefined` is the profile's own effort. */
  readonly value: string | undefined;
  readonly available: boolean;
  readonly current: boolean;
  readonly targetRef: string;
  readonly cost: string | undefined;
  readonly reason: string | undefined;
};

export const effortOptionsFor = (
  draft: Draft,
  models: ReadonlyArray<Model>,
  profile: Profile,
): ReadonlyArray<EffortOptionRow> => {
  const selected = selectedModelFor(draft, models, profile);
  const model = selected?.model;
  const declaredRungs = model !== undefined ? rungsOf(model) : [];
  const allNames: Array<string> = [...KNOWN_ORDER];

  for (const rung of declaredRungs) {
    if (!allNames.includes(rung)) allNames.push(rung);
  }
  if (profile.effort !== undefined && !allNames.includes(profile.effort)) {
    allNames.push(profile.effort);
  }

  return allNames.map((name): EffortOptionRow => {
    const current = profile.effort === name;
    if (model === undefined) {
      const fallbackRef = selected?.ref ?? "No model selected";
      return {
        name,
        value: name,
        available: false,
        current,
        targetRef: fallbackRef,
        cost: undefined,
        reason:
          selected === undefined
            ? "Add a model to the allowlist"
            : `not supported by ${fallbackRef}`,
      };
    }

    const available = declaredRungs.length === 0 ? name === "none" : declaredRungs.includes(name);
    const baseRef = refOf(model);
    const targetRef =
      declaredRungs.length === 0 && name === "none" ? baseRef : `${baseRef}#${name}`;

    if (available) {
      return {
        name,
        value: name,
        available: true,
        current,
        targetRef,
        cost: costLabelOf(model),
        reason: undefined,
      };
    }

    return {
      name,
      value: name,
      available: false,
      current,
      targetRef: baseRef,
      cost: undefined,
      reason: `not supported by ${baseRef}`,
    };
  });
};
export const effortModal = (input: {
  readonly profile: Profile;
  readonly draft: Draft;
  readonly models: ReadonlyArray<Model>;
  /** The heading. Defaults to the primary effort question. */
  readonly title?: string | undefined;
  /** The rows to show. Defaults to the primary's effort options. */
  readonly rows?: ReadonlyArray<EffortOptionRow> | undefined;
  /** The model the requirement is read against, as the header shows it. */
  readonly selectedText?: string | undefined;
  /** The efforts the selected model declares, as the header shows them. */
  readonly availableText?: string | undefined;
  readonly onSelect: (effort: string | undefined) => void;
  readonly onCancel: () => void;
}): JSX.Element => {
  const context = usePlugin();
  const dialogTheme =
    typeof context.theme.surface === "function" ? context.theme.surface("dialog") : context.theme;
  const colors = palette(context.theme, dialogTheme);
  const selected = selectedModelFor(input.draft, input.models, input.profile);
  const rows = input.rows ?? effortOptionsFor(input.draft, input.models, input.profile);
  const selectedModelText =
    input.selectedText ??
    (selected?.model !== undefined
      ? `${selected.alias} (${refOf(selected.model)})`
      : (selected?.ref ?? "No model selected"));
  const supportedList =
    input.availableText ??
    (selected?.model !== undefined
      ? rungsOf(selected.model).join(", ") || "None"
      : "All catalogue efforts");
  const columnHeaders = h(
    "box",
    {
      flexDirection: "row",
      width: "100%",
      columnGap: 2,
      paddingBottom: 1,
      border: ["bottom"],
      borderColor: colors.border,
    },
    h("text", { width: 3, flexShrink: 0, fg: colors.blue, wrapMode: "none" }, ""),
    h("text", { width: 12, flexShrink: 0, fg: colors.blue, wrapMode: "none" }, "Effort"),
    h("text", { width: 12, flexShrink: 0, fg: colors.blue, wrapMode: "none" }, "Status"),
    h(
      "text",
      { width: 36, flexGrow: 1, flexShrink: 1, minWidth: 0, fg: colors.blue, wrapMode: "none" },
      "Selected model",
    ),
    h("text", { width: 12, flexShrink: 0, fg: colors.blue, wrapMode: "none" }, () =>
      "Cost".padStart(12),
    ),
  );
  return listModal<EffortOptionRow>({
    title: input.title ?? `The effort for "${input.profile.name}"`,
    headerFields: [
      { label: "Selected model", value: () => selectedModelText },
      { label: "Available efforts", value: () => supportedList },
    ],
    columnHeaders,
    rows,
    isAvailable: (row) => row.available,
    isCurrent: (row) => row.current,
    onSelect: (row) => input.onSelect(row.value),
    onCancel: input.onCancel,
    footerSelectLabel: "Select effort",
    renderCells: (row, state) => {
      const nameColor = () => {
        if (!row.available) return state.colors.disabled;
        if (state.focused || state.hovered) return state.colors.cyan;
        return state.colors.green;
      };
      const statusColor = () => (row.available ? state.colors.green : state.colors.disabled);
      const targetColor = () => {
        if (!row.available) return state.colors.disabled;
        if (state.focused || state.hovered) return state.colors.text;
        return state.colors.teal;
      };
      return [
        h(
          "text",
          {
            width: 12,
            flexShrink: 0,
            fg: nameColor,
            attributes: row.available ? TextAttributes.BOLD : TextAttributes.DIM,
            wrapMode: "none",
          },
          row.name,
        ),
        h(
          "text",
          { width: 12, flexShrink: 0, fg: statusColor, wrapMode: "none" },
          row.available ? "available" : "disabled",
        ),
        h(
          "text",
          {
            width: 36,
            flexGrow: 1,
            flexShrink: 1,
            minWidth: 0,
            fg: targetColor,
            truncate: true,
            wrapMode: "none",
          },
          row.available ? row.targetRef : (row.reason ?? "not supported"),
        ),
        h(
          "text",
          {
            width: 12,
            flexShrink: 0,
            fg: () => (row.available ? state.colors.muted : state.colors.disabled),
            wrapMode: "none",
          },
          () => (row.cost ?? "-").padStart(12),
        ),
      ];
    },
  });
};

/** The model the crosscheck effort is read against, as the modal names it. */
export const crosscheckSelectedText = (
  draft: Draft,
  models: ReadonlyArray<Model>,
  profile: Profile,
): string => {
  const pinnedAlias = profile.crosscheck?.pinned;
  if (pinnedAlias === undefined) return "Auto (crosscheck list)";
  const entry = usableDraft(draft, models).models.find((one) => one.alias === pinnedAlias);
  const model = entry === undefined ? undefined : findCatalogModel(models, entry.ref);
  return model === undefined ? pinnedAlias : `${pinnedAlias} (${refOf(model)})`;
};

/** The crosscheck effort control, in the same modal the primary effort uses. */

export const effortPicker = async (input: {
  readonly dialog: Dialog;
  readonly draft: Draft;
  readonly models: ReadonlyArray<Model>;
  readonly profile: Profile;
}): Promise<Edit | undefined> =>
  new Promise<Edit | undefined>((resolve) => {
    let settled = false;
    const finish = (value: Edit | undefined): void => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    const selected = selectedModelFor(input.draft, input.models, input.profile);
    const selectedAlias =
      selected !== undefined && input.draft.models.some((one) => one.alias === selected.alias)
        ? selected.alias
        : undefined;

    input.dialog.show(
      () =>
        effortModal({
          profile: input.profile,
          draft: input.draft,
          models: input.models,
          onSelect: (chosen) => {
            if (chosen === undefined || chosen === input.profile.effort) {
              finish(undefined);
              return;
            }
            finish({
              kind: "effort",
              profile: input.profile.name,
              effort: chosen,
              pinned: input.profile.pinned ?? selectedAlias,
            });
          },
          onCancel: () => finish(undefined),
        }),
      () => finish(undefined),
    );
    input.dialog.set({ size: "large", centered: true });
  });
