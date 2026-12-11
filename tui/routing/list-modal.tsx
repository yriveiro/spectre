import { usePlugin } from "@opencode/plugin/tui";
import type { DialogSelectOption } from "@opencode/plugin/tui/context";
import { type KeyEvent, TextAttributes } from "@opentui/core";
import type { JSX } from "@opentui/solid";
import { createSignal } from "solid-js";
import { bindKeyboard, field, h, type Palette, palette } from "../render.ts";
import { enabledIndicesOf, initialFocusedIndex, makeStepFocus } from "./focus.ts";

/**
 * The list shell the routing modals share: a titled dialog with two header
 * fields, a column header, a focusable row list that walks only the
 * available rows, and a footer naming the keys. One generic definition, so
 * the effort and provider lists cannot drift apart.
 */

/**
 * The dialog select filter every routing picker shares: a blank query keeps
 * every option, otherwise every token must appear somewhere in the row.
 * One definition, so all pickers search the same way.
 */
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

export type ListModalHeaderField = {
  readonly label: string;
  readonly value: () => string;
};

export function listModal<Row>(input: {
  readonly title: string;
  readonly headerFields: ReadonlyArray<ListModalHeaderField>;
  readonly columnHeaders: JSX.Element;
  readonly rows: ReadonlyArray<Row>;
  readonly isAvailable: (row: Row) => boolean;
  readonly isCurrent: (row: Row) => boolean;
  readonly onSelect: (row: Row) => void;
  readonly onCancel: () => void;
  readonly footerSelectLabel: string;
  readonly renderCells: (
    row: Row,
    state: { readonly focused: boolean; readonly hovered: boolean; readonly colors: Palette },
  ) => ReadonlyArray<JSX.Element>;
}): JSX.Element {
  const context = usePlugin();
  const dialogTheme =
    typeof context.theme.surface === "function" ? context.theme.surface("dialog") : context.theme;
  const colors = palette(context.theme, dialogTheme);
  const availability = input.rows.map((row) => ({
    available: input.isAvailable(row),
    current: input.isCurrent(row),
  }));
  const enabled = enabledIndicesOf(availability);
  const initial = initialFocusedIndex(availability);
  const [focusedIndex, setFocusedIndex] = createSignal(initial);
  const step = makeStepFocus(enabled, focusedIndex, setFocusedIndex);

  bindKeyboard(context.renderer, (event: KeyEvent) => {
    const key = event.name || event.sequence || "";
    if (key === "down" || key === "j") {
      event.preventDefault();
      event.stopPropagation();
      step(1);
      return;
    }
    if (key === "up" || key === "k") {
      event.preventDefault();
      event.stopPropagation();
      step(-1);
      return;
    }
    if (key === "return" || key === "enter") {
      event.preventDefault();
      event.stopPropagation();
      const row = input.rows[focusedIndex()];
      if (row !== undefined && input.isAvailable(row)) input.onSelect(row);
      return;
    }
    if (key === "escape") {
      event.preventDefault();
      event.stopPropagation();
      input.onCancel();
    }
  });

  const markerFor = (row: Row, focused: boolean): string => {
    const current = input.isCurrent(row);
    if (current && focused) return "▸●";
    if (current) return " ●";
    if (focused) return "▸ ";
    return "  ";
  };

  return h(
    "box",
    {
      flexDirection: "column",
      width: "100%",
      border: true,
      borderStyle: "rounded",
      borderColor: colors.borderOuter,
      backgroundColor: colors.modalBg,
    },
    h(
      "box",
      {
        flexDirection: "column",
        width: "100%",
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
        { flexDirection: "row", justifyContent: "space-between", width: "100%" },
        h("text", { fg: colors.text, attributes: TextAttributes.BOLD }, input.title),
        h("text", { fg: colors.teal, onMouseUp: input.onCancel }, "Esc"),
      ),
      ...input.headerFields.map((one) => field(dialogTheme, one.label, one.value)),
    ),
    h(
      "box",
      {
        flexDirection: "column",
        width: "100%",
        paddingLeft: 3,
        paddingRight: 3,
        paddingTop: 1,
        paddingBottom: 1,
      },
      input.columnHeaders,
      ...input.rows.map((row, index) => {
        const [hovered, setHovered] = createSignal(false);
        const available = input.isAvailable(row);
        const isFocused = () => focusedIndex() === index;
        return h(
          "box",
          {
            flexDirection: "row",
            width: "100%",
            columnGap: 2,
            backgroundColor: () =>
              available && (isFocused() || hovered()) ? colors.rowHoverBg : undefined,
            onMouseOver: () => {
              setHovered(true);
              if (available) setFocusedIndex(index);
            },
            onMouseOut: () => setHovered(false),
            onMouseUp: () => {
              if (available) input.onSelect(row);
            },
          },
          h(
            "text",
            {
              width: 3,
              flexShrink: 0,
              fg: () => (available ? colors.cyan : colors.disabled),
              wrapMode: "none",
            },
            () => markerFor(row, isFocused()),
          ),
          ...input.renderCells(row, {
            get focused() {
              return isFocused();
            },
            get hovered() {
              return hovered();
            },
            colors,
          }),
        );
      }),
    ),
    h(
      "box",
      {
        flexDirection: "row",
        justifyContent: "space-between",
        backgroundColor: colors.insetBg,
        border: ["top"],
        borderColor: colors.border,
        paddingLeft: 3,
        paddingRight: 3,
        paddingTop: 1,
        paddingBottom: 1,
      },
      h(
        "box",
        { flexDirection: "row", gap: 3 },
        h(
          "text",
          { fg: colors.text, attributes: TextAttributes.BOLD },
          "Enter ",
          h("span", { style: { fg: colors.muted } }, input.footerSelectLabel),
        ),
        h(
          "text",
          { fg: colors.text, attributes: TextAttributes.BOLD },
          "↑/↓ ",
          h("span", { style: { fg: colors.muted } }, "Navigate available"),
        ),
      ),
      h(
        "text",
        { fg: colors.text, attributes: TextAttributes.BOLD, onMouseUp: input.onCancel },
        "Esc ",
        h("span", { style: { fg: colors.muted } }, "Back"),
      ),
    ),
  );
}
