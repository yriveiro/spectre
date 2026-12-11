/**
 * The provider controls: the provider options, the provider modal, and the
 * picker that opens it. One cluster, so the modal and its options cannot
 * drift apart.
 */
import { usePlugin } from "@opencode/plugin/tui";
import type { Dialog, DialogSelectOption } from "@opencode/plugin/tui/context";
import { TextAttributes } from "@opentui/core";
import type { JSX } from "@opentui/solid";
import { isFree } from "../../tools/definitions/routing/index.ts";
import { h, palette } from "../render.ts";
import {
  findCatalogModel,
  isModelUsable,
  usableDraft,
  type Draft,
  type Model,
} from "./data.ts";
import { type Edit, matches } from "./controls.tsx";
import { availableProviders, DEFAULT_PROVIDER } from "./controls-models.tsx";
import { costLabelOf } from "./controls-models.tsx";
import { listModal } from "./list-modal.tsx";

export type ProviderOptionRow = {
  readonly name: string;
  readonly available: boolean;
  readonly current: boolean;
  readonly modelCount: number;
  readonly freeCount: number;
};

export const providerOptionsFor = (
  draft: Draft,
  models: ReadonlyArray<Model>,
): ReadonlyArray<ProviderOptionRow> => {
  const available = availableProviders(models);
  const allNames: Array<string> = [...available];
  if (draft.provider !== undefined && !allNames.includes(draft.provider)) {
    allNames.unshift(draft.provider);
  }
  return allNames.map((name): ProviderOptionRow => {
    const providerModels = models.filter((one) => isModelUsable(one, name));
    const freeCount = providerModels.filter((one) => isFree(one)).length;
    return {
      name,
      available: available.includes(name),
      current: draft.provider === name,
      modelCount: providerModels.length,
      freeCount,
    };
  });
};

export const providerModal = (input: {
  readonly draft: Draft;
  readonly models: ReadonlyArray<Model>;
  readonly onSelect: (provider: string) => void;
  readonly onCancel: () => void;
}): JSX.Element => {
  const context = usePlugin();
  const dialogTheme =
    typeof context.theme.surface === "function" ? context.theme.surface("dialog") : context.theme;
  const colors = palette(context.theme, dialogTheme);
  const rows = providerOptionsFor(input.draft, input.models);
  const currentProviderText = input.draft.provider ?? `${DEFAULT_PROVIDER} (default)`;
  const availableList =
    rows
      .filter((one) => one.available)
      .map((one) => one.name)
      .join(", ") || "None";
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
    h("text", { width: 20, flexShrink: 0, fg: colors.blue, wrapMode: "none" }, "Provider"),
    h("text", { width: 12, flexShrink: 0, fg: colors.blue, wrapMode: "none" }, "Status"),
    h(
      "text",
      { width: 28, flexGrow: 1, flexShrink: 1, minWidth: 0, fg: colors.blue, wrapMode: "none" },
      "Models",
    ),
    h("text", { width: 12, flexShrink: 0, fg: colors.blue, wrapMode: "none" }, () =>
      "Free".padStart(12),
    ),
  );
  return listModal<ProviderOptionRow>({
    title: "Select default provider",
    headerFields: [
      { label: "Current provider", value: () => currentProviderText },
      { label: "Available providers", value: () => availableList },
    ],
    columnHeaders,
    rows,
    isAvailable: (row) => row.available,
    isCurrent: (row) => row.current,
    onSelect: (row) => input.onSelect(row.name),
    onCancel: input.onCancel,
    footerSelectLabel: "Select provider",
    renderCells: (row, state) => {
      const nameColor = () => {
        if (!row.available) return state.colors.disabled;
        if (state.focused || state.hovered) return state.colors.cyan;
        return state.colors.green;
      };
      const statusColor = () => (row.available ? state.colors.green : state.colors.disabled);
      const detailColor = () => {
        if (!row.available) return state.colors.disabled;
        if (state.focused || state.hovered) return state.colors.text;
        return state.colors.teal;
      };
      return [
        h(
          "text",
          {
            width: 20,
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
            width: 28,
            flexGrow: 1,
            flexShrink: 1,
            minWidth: 0,
            fg: detailColor,
            truncate: true,
            wrapMode: "none",
          },
          row.available
            ? `${row.modelCount} usable model${row.modelCount === 1 ? "" : "s"}`
            : "Not available in this session",
        ),
        h(
          "text",
          {
            width: 12,
            flexShrink: 0,
            fg: () => (row.available ? state.colors.muted : state.colors.disabled),
            wrapMode: "none",
          },
          () => (row.available ? `${row.freeCount} free` : "-").padStart(12),
        ),
      ];
    },
  });
};

export const providerPicker = async (input: {
  readonly dialog: Dialog;
  readonly draft: Draft;
  readonly models: ReadonlyArray<Model>;
}): Promise<Edit | undefined> => {
  const providers = availableProviders(input.models);
  if (providers.length === 0) return undefined;

  return new Promise<Edit | undefined>((resolve) => {
    let settled = false;
    const finish = (value: Edit | undefined): void => {
      if (settled) return;
      settled = true;
      resolve(value);
    };

    input.dialog.show(
      () =>
        providerModal({
          draft: input.draft,
          models: input.models,
          onSelect: (chosen) => {
            if (chosen === input.draft.provider) {
              finish(undefined);
              return;
            }
            finish({ kind: "provider", provider: chosen });
          },
          onCancel: () => finish(undefined),
        }),
      () => finish(undefined),
    );
    input.dialog.set({ size: "large", centered: true });
  });
};

export const removeModelPicker = async (input: {
  readonly dialog: Dialog;
  readonly draft: Draft;
  readonly models: ReadonlyArray<Model>;
}): Promise<Edit | undefined> => {
  const cleanDraft = usableDraft(input.draft, input.models);
  if (cleanDraft.models.length === 0) return undefined;

  const options: Array<DialogSelectOption<string>> = cleanDraft.models.map((entry) => {
    const model = findCatalogModel(input.models, entry.ref);
    const cost = model !== undefined ? costLabelOf(model) : "-";
    return {
      title: entry.alias,
      value: entry.alias,
      description: entry.ref,
      footer: cost,
    };
  });

  const pending = input.dialog.select({
    title: "Remove a model from the allowlist",
    placeholder: "Search the allowlist",
    options,
    search: matches,
  });
  input.dialog.set({ size: "large", centered: true });
  const alias = await pending;
  if (alias === undefined) return undefined;

  return { kind: "remove-model", alias };
};
