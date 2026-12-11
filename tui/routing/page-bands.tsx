/** Row renderers: the shared hover shell and one row per table. */
import { type RGBA, TextAttributes } from "@opentui/core";
import type { JSX } from "@opentui/solid";
import { createSignal } from "solid-js";
import { h, type Palette, show } from "../render.ts";
import { infoBadge, moveBadges, removeBadge, statusToggleBadge } from "./badges.tsx";
import {
  formatCost,
  isCustomProfile,
  isProfileEnabled,
  normalizeCost,
  type Profile,
} from "./data.ts";
import { selectControl } from "./page-modal.tsx";
import {
  crosscheckEffortValue,
  crosscheckValue,
  type EntryRow,
  INDENT,
  isExpensiveCost,
  type LayoutMetrics,
  type ProfileRow,
  rungsView,
} from "./page-types.ts";

const rowShell = (
  colors: Palette,
  onSelect: () => void,
  children: ReadonlyArray<JSX.Element>,
): JSX.Element => {
  const [hovered, setHovered] = createSignal(false);
  return h(
    "box",
    {
      flexDirection: "column",
      width: "100%",
      backgroundColor: () => (hovered() ? colors.rowHoverBg : undefined),
      onMouseOver: () => {
        setHovered(true);
        onSelect();
      },
      onMouseOut: () => setHovered(false),
    },
    ...children,
  );
};

export const cell = (width: number, value: () => string, tone: RGBA): JSX.Element =>
  h("text", { width, flexShrink: 0, fg: tone, truncate: true, wrapMode: "none" }, value);

export const modelCell = (width: number, value: () => string, tone: RGBA): JSX.Element =>
  h(
    "text",
    {
      width,
      flexGrow: 1,
      flexShrink: 1,
      flexBasis: 0,
      minWidth: 0,
      fg: tone,
      truncate: true,
      wrapMode: "none",
    },
    value,
  );

export const costCell = (width: number, value: () => string, tone: RGBA): JSX.Element =>
  h("text", { width, flexShrink: 0, fg: tone, wrapMode: "none" }, () => value().padStart(width));

export const indentedLine = (tone: RGBA, text: string): JSX.Element =>
  h(
    "box",
    { paddingLeft: INDENT, paddingRight: 1 },
    h("text", { fg: tone, wrapMode: "word" }, text),
  );

export const profileListRow = (
  colors: Palette,
  cols: LayoutMetrics["profileListColumns"],
  profile: Profile,
  selected: boolean,
  actions: {
    readonly toggle: () => void;
    readonly info: () => void;
    readonly remove: () => void;
    readonly selectRow: () => void;
  },
): JSX.Element => {
  const enabled = isProfileEnabled(profile);
  const custom = isCustomProfile(profile);
  const nameProps = {
    width: cols.name,
    flexShrink: 0,
    fg: selected ? colors.cyan : enabled ? colors.text : colors.muted,
    attributes: selected ? TextAttributes.BOLD : TextAttributes.NONE,
    truncate: true,
    wrapMode: "none",
    onMouseUp: actions.toggle,
  };
  return rowShell(colors, () => actions.selectRow(), [
    h(
      "box",
      { flexDirection: "row", columnGap: 1, width: "100%" },
      cell(cols.gutter, () => (selected ? "▸" : " "), colors.cyan),
      infoBadge({ colors, width: cols.info, onOpen: actions.info }),
      h("text", nameProps, () => profile.name),
      cell(cols.kind, () => (custom ? "custom" : "default"), custom ? colors.teal : colors.muted),
      statusToggleBadge({ colors, width: cols.status, enabled, onToggle: actions.toggle }),
      modelCell(
        cols.summary,
        () => profile.match ?? profile.why ?? "-",
        enabled ? colors.muted : colors.disabled,
      ),
      custom
        ? removeBadge({ colors, width: cols.remove, onRemove: actions.remove })
        : cell(cols.remove, () => "-", colors.faint),
    ),
  ]);
};

export const profileRow = (
  colors: Palette,
  cols: LayoutMetrics["profileColumns"],
  row: ProfileRow,
  selected: boolean,
  actions: {
    readonly effort: () => void;
    readonly pin: () => void;
    readonly crosscheck: () => void;
    readonly crosscheckEffort: () => void;
    readonly info: () => void;
    readonly selectRow: () => void;
  },
): JSX.Element => {
  const profile = row.profile;
  const costText = normalizeCost(row.resolution?.cost) ?? "-";
  const costTone = isExpensiveCost(costText) ? colors.yellow : colors.muted;
  const crossCostText = normalizeCost(row.resolution?.crosscheckCost) ?? "-";
  const crossCostTone = isExpensiveCost(crossCostText) ? colors.yellow : colors.muted;
  const effort = profile.effort ?? (profile.pinned !== undefined ? "Pinned" : "-");
  const ref = row.resolution?.ref ?? "-";
  const nameProps = {
    width: cols.name,
    flexShrink: 0,
    fg: selected ? colors.cyan : colors.text,
    attributes: selected ? TextAttributes.BOLD : TextAttributes.NONE,
    truncate: true,
    wrapMode: "none",
    onMouseUp: actions.effort,
  };
  return rowShell(colors, () => actions.selectRow(), [
    h(
      "box",
      { flexDirection: "row", columnGap: 1, width: "100%" },
      cell(cols.gutter, () => (selected ? "▸" : " "), colors.cyan),
      infoBadge({ colors, width: cols.info, onOpen: actions.info }),
      h("text", nameProps, () => profile.name),
      selectControl({
        colors,
        width: cols.model,
        flexGrow: 1,
        value: ref,
        onOpen: actions.pin,
      }),
      selectControl({ colors, width: cols.effort, value: effort, onOpen: actions.effort }),
      costCell(cols.cost, () => costText, costTone),
    ),
    h(
      "box",
      {
        flexDirection: "row",
        alignItems: "center",
        width: "100%",
        columnGap: 1,
      },
      h(
        "box",
        {
          // The label is right-aligned so both selects start at the Model and
          // Effort columns whatever width the Profile column takes.
          width: cols.gutter + cols.info + cols.name + 2,
          flexShrink: 0,
          flexDirection: "row",
          justifyContent: "flex-end",
        },
        h("text", { fg: colors.blue, wrapMode: "none" }, "↳ crosscheck:"),
      ),
      selectControl({
        colors,
        width: cols.model,
        flexGrow: 1,
        value: crosscheckValue(row),
        tone: profile.crosscheck === undefined ? colors.muted : undefined,
        onOpen: actions.crosscheck,
      }),
      selectControl({
        colors,
        width: cols.effort,
        value: crosscheckEffortValue(row),
        tone: profile.crosscheck === undefined ? colors.muted : undefined,
        onOpen: actions.crosscheckEffort,
      }),
      costCell(cols.cost, () => crossCostText, crossCostTone),
    ),
    show(
      () => row.resolution?.crosscheckProblem !== undefined,
      () => indentedLine(colors.warning, row.resolution?.crosscheckProblem ?? ""),
    ),
    show(
      () => row.resolution !== undefined && row.resolution.problem !== undefined,
      () => indentedLine(colors.warning, row.resolution?.problem ?? ""),
    ),
  ]);
};

export const priorityCell = (input: {
  readonly colors: Palette;
  readonly width: number;
  readonly order: number | undefined;
  readonly up: (() => void) | undefined;
  readonly down: (() => void) | undefined;
}): JSX.Element =>
  h(
    "box",
    {
      width: input.width,
      flexShrink: 0,
      flexDirection: "row",
      columnGap: 1,
    },
    h(
      "text",
      { fg: input.colors.faint, wrapMode: "none" },
      input.order === undefined ? "-" : String(input.order),
    ),
    input.up === undefined || input.down === undefined
      ? null
      : moveBadges({ colors: input.colors, onUp: input.up, onDown: input.down }),
  );

export const entryRow = (
  colors: Palette,
  cols: LayoutMetrics["entryColumns"],
  row: EntryRow,
  selected: boolean,
  mode: "allowlist" | "crosscheck",
  order: number | undefined,
  actions: {
    readonly enabled?: boolean;
    readonly up?: (() => void) | undefined;
    readonly down?: (() => void) | undefined;
    readonly toggle?: (() => void) | undefined;
    readonly remove?: (() => void) | undefined;
    readonly selectRow: () => void;
  },
): JSX.Element => {
  const model = row.model;
  return rowShell(colors, () => actions.selectRow(), [
    h(
      "box",
      { flexDirection: "row", columnGap: 1, width: "100%" },
      cell(cols.gutter, () => (selected ? "▸" : " "), colors.cyan),
      priorityCell({
        colors,
        width: cols.priority,
        order,
        up: mode === "crosscheck" && actions.enabled !== true ? undefined : actions.up,
        down: mode === "crosscheck" && actions.enabled !== true ? undefined : actions.down,
      }),
      cell(cols.alias, () => row.alias, selected ? colors.cyan : colors.text),
      cell(cols.family, () => model?.family ?? "-", colors.text),
      cell(
        cols.rungs,
        () => (model === undefined || model.rungs.length === 0 ? "-" : rungsView(model.rungs)),
        colors.muted,
      ),
      modelCell(cols.model, () => row.ref, colors.text),
      costCell(
        cols.cost,
        () => (model === undefined ? "-" : formatCost(model.costInput, model.costOutput)),
        colors.muted,
      ),
      mode === "crosscheck"
        ? statusToggleBadge({
            colors,
            width: cols.remove,
            enabled: actions.enabled ?? false,
            onToggle: actions.toggle ?? (() => {}),
          })
        : removeBadge({
            colors,
            width: cols.remove,
            onRemove: actions.remove ?? (() => {}),
          }),
    ),
  ]);
};
