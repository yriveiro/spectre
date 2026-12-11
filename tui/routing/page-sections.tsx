/** Page sections: warnings, tab bar, table chrome, footer button, preview tab. */
import type { ResolvedTheme } from "@opencode/theme/tui";
import { type RGBA, TextAttributes } from "@opentui/core";
import type { JSX } from "@opentui/solid";
import { createSignal } from "solid-js";
import { FILE_NAME } from "../../tools/definitions/routing/index.ts";
import { h, type Palette } from "../render.ts";
import { preview } from "./controls-preview.tsx";
import type { Draft, FallbackReason, Model } from "./data.ts";
import { cell, costCell, modelCell } from "./page-bands.tsx";
import { INDENT, type LayoutMetrics, type TabId } from "./page-types.ts";
export type WarningItem = {
  readonly tone: "warning" | "error";
  readonly text: string;
};

export const warningsOf = (input: {
  readonly loading: boolean | undefined;
  readonly source: string | undefined;
  readonly fallback: FallbackReason | undefined;
  readonly directory: string;
  readonly problems: ReadonlyArray<string>;
}): ReadonlyArray<WarningItem> => {
  const items: Array<WarningItem> = [];
  if (input.loading !== true) {
    if (input.fallback === "empty-models") {
      items.push({
        tone: "warning",
        text: `No models configured in ${input.source ?? FILE_NAME} — using defaults from current session model.`,
      });
    } else if (input.fallback === "unavailable-models") {
      items.push({
        tone: "warning",
        text: `No configured models in ${input.source ?? FILE_NAME} are available in this session — using defaults from current session model.`,
      });
    } else if (input.fallback === "missing-file" || input.source === undefined) {
      items.push({
        tone: "warning",
        text: `No ${FILE_NAME} found in ${input.directory} — using defaults from current session model.`,
      });
    }
  }
  for (const problem of input.problems) {
    items.push({ tone: "error", text: problem });
  }
  return items;
};

export const warningsSection = (
  colors: Palette,
  warnings: ReadonlyArray<WarningItem>,
): JSX.Element | null => {
  if (warnings.length === 0) return null;
  return h(
    "box",
    { flexDirection: "column", width: "100%" },
    h(
      "text",
      { fg: colors.warning, attributes: TextAttributes.BOLD, wrapMode: "none" },
      "Warnings:",
    ),
    ...warnings.map((item) =>
      h(
        "box",
        { flexDirection: "row", paddingLeft: INDENT, paddingRight: 1, gap: 1, width: "100%" },
        h(
          "text",
          { flexShrink: 0, fg: item.tone === "error" ? colors.red : colors.warning },
          "• ⚠",
        ),
        h(
          "text",
          {
            fg: item.tone === "error" ? colors.red : colors.warning,
            flexGrow: 1,
            flexShrink: 1,
            minWidth: 0,
            wrapMode: "word",
          },
          item.text,
        ),
      ),
    ),
  );
};

export const tabBar = (input: {
  readonly colors: Palette;
  readonly active: TabId;
  readonly configuredCount: number;
  readonly profileCount: number;
  readonly allowCount: number;
  readonly crosscheckCount: number;
  readonly onSelect: (tab: TabId) => void;
}): JSX.Element => {
  const items: ReadonlyArray<{ readonly id: TabId; readonly label: string }> = [
    { id: "configured", label: `Configured (${input.configuredCount})` },
    { id: "profiles", label: `Profiles (${input.profileCount})` },
    { id: "allowlist", label: `Allowlist (${input.allowCount})` },
    { id: "crosscheck", label: `Crosscheck (${input.crosscheckCount})` },
    { id: "preview", label: "Preview" },
  ];

  return h(
    "box",
    {
      flexDirection: "row",
      justifyContent: "space-between",
      flexShrink: 0,
      backgroundColor: input.colors.insetBg,
      border: ["bottom"],
      borderColor: input.colors.border,
      paddingLeft: 3,
      paddingRight: 3,
      paddingTop: 1,
      paddingBottom: 1,
    },
    h(
      "box",
      { flexDirection: "row", gap: 2, flexShrink: 0 },
      ...items.map((item) => {
        const selected = item.id === input.active;
        return h(
          "box",
          {
            paddingLeft: 1,
            paddingRight: 1,
            backgroundColor: selected ? input.colors.modalBg : undefined,
            onMouseUp: () => input.onSelect(item.id),
          },
          h(
            "text",
            {
              fg: selected ? input.colors.cyan : input.colors.muted,
              attributes: selected ? TextAttributes.BOLD : TextAttributes.NONE,
              wrapMode: "none",
            },
            selected ? `▸ ${item.label}` : `  ${item.label}`,
          ),
        );
      }),
    ),
  );
};

export const section = (
  colors: Palette,
  caption: string | undefined,
  head: ReadonlyArray<JSX.Element>,
  body: JSX.Element,
): JSX.Element =>
  h(
    "box",
    { flexDirection: "column", width: "100%", gap: 1 },
    caption !== undefined ? h("text", { fg: colors.muted, wrapMode: "word" }, caption) : null,
    h(
      "box",
      {
        flexDirection: "row",
        columnGap: 1,
        width: "100%",
        paddingTop: 1,
        paddingBottom: 1,
        border: ["bottom"],
        borderColor: colors.border,
      },
      head,
    ),
    body,
  );

export const headerCells = {
  profiles: (
    colors: Palette,
    cols: LayoutMetrics["profileColumns"],
  ): ReadonlyArray<JSX.Element> => [
    cell(cols.gutter, () => "", colors.blue),
    cell(cols.info, () => "Info", colors.blue),
    cell(cols.name, () => "Profile", colors.blue),
    modelCell(cols.model, () => "Model", colors.blue),
    cell(cols.effort, () => "Effort", colors.blue),
    costCell(cols.cost, () => "Cost", colors.blue),
  ],
  profileList: (
    colors: Palette,
    cols: LayoutMetrics["profileListColumns"],
  ): ReadonlyArray<JSX.Element> => [
    cell(cols.gutter, () => "", colors.blue),
    cell(cols.info, () => "Info", colors.blue),
    cell(cols.name, () => "Profile", colors.blue),
    cell(cols.kind, () => "Kind", colors.blue),
    cell(cols.status, () => "Status", colors.blue),
    modelCell(cols.summary, () => "When to use", colors.blue),
    cell(cols.remove, () => "Remove", colors.blue),
  ],
  entries: (
    colors: Palette,
    cols: LayoutMetrics["entryColumns"],
    mode: "allowlist" | "crosscheck",
  ): ReadonlyArray<JSX.Element> => [
    cell(cols.gutter, () => "", colors.blue),
    cell(cols.priority, () => "Priority", colors.blue),
    cell(cols.alias, () => "Alias", colors.blue),
    cell(cols.family, () => "Family", colors.blue),
    cell(cols.rungs, () => "Rungs", colors.blue),
    modelCell(cols.model, () => "Model", colors.blue),
    costCell(cols.cost, () => "Cost", colors.blue),
    cell(cols.remove, () => (mode === "crosscheck" ? "Crosscheck" : "Remove"), colors.blue),
  ],
};

export const footerButton = (input: {
  readonly key: string;
  readonly label: string;
  readonly hoverKeyColor: RGBA;
  readonly textColor: RGBA;
  readonly mutedColor: RGBA;
  readonly onPress: () => void;
}): JSX.Element => {
  const [hovered, setHovered] = createSignal(false);
  return h(
    "text",
    {
      fg: () => (hovered() ? input.hoverKeyColor : input.textColor),
      attributes: TextAttributes.BOLD,
      wrapMode: "none",
      onMouseOver: () => setHovered(true),
      onMouseOut: () => setHovered(false),
      onMouseUp: input.onPress,
    },
    `${input.key} `,
    h(
      "span",
      {
        style: () => ({
          fg: hovered() ? input.textColor : input.mutedColor,
        }),
      },
      input.label,
    ),
  );
};

export const previewTab = (
  colors: Palette,
  theme: ResolvedTheme,
  draft: Draft,
  catalogue: ReadonlyArray<Model>,
): JSX.Element =>
  h(
    "box",
    { flexDirection: "column", gap: 1, width: "100%" },
    h(
      "box",
      {
        flexDirection: "column",
        width: "100%",
        border: true,
        borderStyle: "rounded",
        borderColor: colors.border,
        backgroundColor: colors.insetBg,
        paddingLeft: 2,
        paddingRight: 2,
        paddingTop: 1,
        paddingBottom: 1,
      },
      preview({ theme, draft, models: catalogue }),
    ),
    h(
      "text",
      { fg: colors.muted, wrapMode: "word" },
      "The page writes nothing by itself. Press Enter to write spectre.json.",
    ),
  );
