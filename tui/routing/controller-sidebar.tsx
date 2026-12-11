/**
 * The routing sidebar section: the collapsible profile list, the collapsed
 * summary, and the history link. Pure rendering, so every caller reads the
 * same rows through the same callbacks.
 */
import type { Plugin } from "@opencode/plugin/tui";
import { TextAttributes } from "@opentui/core";
import type { JSX } from "@opentui/solid";
import { FILE_NAME } from "../../tools/definitions/routing/index.ts";
import { h, show } from "../render.ts";
import {
  type Draft,
  effortDots,
  type FallbackReason,
  type Resolution,
  type SelectionMethod,
} from "./data.ts";

const collapsedSummary = (
  theme: Plugin.Context["theme"],
  rows: ReadonlyArray<Resolution>,
  usingDefaults: boolean,
  method: SelectionMethod["badge"],
): JSX.Element => {
  const active = rows.filter((one) => one.problem === undefined && one.ref !== undefined).length;
  const bad = rows.filter((one) => one.problem !== undefined).length;
  if (usingDefaults && bad === 0) {
    return h(
      "text",
      { fg: theme.text.muted, wrapMode: "none", truncate: true, flexShrink: 1, minWidth: 0 },
      " (",
      h("span", { style: { fg: theme.text.feedback.warning.base } }, "⚠"),
      ` defaults · ${method})`,
    );
  }
  const errors = bad > 0 ? `, ${bad} error${bad > 1 ? "s" : ""}` : "";
  return h(
    "text",
    { fg: theme.text.muted, wrapMode: "none", truncate: true, flexShrink: 1, minWidth: 0 },
    ` (${active} active${errors} · ${method})`,
  );
};

const sidebarRow = (
  theme: Plugin.Context["theme"],
  row: Resolution,
  usingDefaults: boolean,
  onOpen: () => void,
): JSX.Element => {
  const failed = row.problem !== undefined;
  const errorColor = theme.text.feedback.error?.base ?? theme.text.feedback.warning.base;
  const dotColor = failed
    ? errorColor
    : usingDefaults
      ? theme.text.feedback.warning.base
      : (theme.text.feedback.success?.base ?? theme.text.base);
  const statusColor = failed ? errorColor : theme.text.muted;
  const aliasText = failed ? "Error" : (row.alias ?? row.ref ?? "-");
  const dots = failed ? "" : effortDots(row.rung);

  return h(
    "box",
    {
      flexDirection: "row",
      gap: 1,
      minWidth: 0,
      onMouseUp: onOpen,
    },
    h("text", { flexShrink: 0, fg: dotColor }, "•"),
    h(
      "text",
      {
        fg: theme.text.base,
        attributes: TextAttributes.BOLD,
        wrapMode: "none",
        truncate: true,
        flexGrow: 1,
        flexShrink: 1,
        minWidth: 0,
      },
      row.profile,
    ),
    h(
      "text",
      {
        fg: statusColor,
        wrapMode: "none",
        flexShrink: 0,
      },
      aliasText,
    ),
    h(
      "text",
      {
        fg: statusColor,
        wrapMode: "none",
        flexShrink: 0,
      },
      dots,
    ),
  );
};

const sidebarHeader = (input: {
  readonly theme: Plugin.Context["theme"];
  readonly open: () => boolean;
  readonly onToggle: () => void;
  readonly onOpenModal: () => void;
  readonly rows: () => ReadonlyArray<Resolution>;
  readonly usingDefaults: () => boolean;
  readonly method: () => SelectionMethod["badge"];
}): JSX.Element =>
  h(
    "box",
    { flexDirection: "row", gap: 1, width: "100%", minWidth: 0 },
    // The wedge is its own box, so a click on it toggles the collapse and
    // stops there, and a click anywhere else on the header opens the modal.
    // Two handlers in disjoint subtrees cannot fire for one click.
    h(
      "box",
      { flexShrink: 0, onMouseDown: input.onToggle },
      h("text", { fg: input.theme.text.base, flexShrink: 0 }, () => (input.open() ? "▼" : "▶")),
    ),
    h(
      "box",
      {
        flexDirection: "row",
        justifyContent: "space-between",
        gap: 1,
        minWidth: 0,
        flexShrink: 1,
        onMouseDown: input.onOpenModal,
      },
      h(
        "box",
        { flexDirection: "row", minWidth: 0, flexShrink: 1 },
        h(
          "text",
          {
            fg: input.theme.text.base,
            attributes: TextAttributes.BOLD,
            wrapMode: "none",
            flexShrink: 0,
          },
          "Routing",
        ),
        () =>
          input.open()
            ? null
            : collapsedSummary(input.theme, input.rows(), input.usingDefaults(), input.method()),
      ),
      show(
        () => input.open(),
        () =>
          h("text", { fg: input.theme.text.muted, wrapMode: "none", flexShrink: 0 }, input.method),
      ),
    ),
  );

export const sidebarFallbackLabel = (reason: FallbackReason | undefined): string => {
  if (reason === "empty-models") return "No models — using defaults";
  if (reason === "unavailable-models") return "Models unavailable — defaults";
  return `No ${FILE_NAME} — using defaults`;
};

const sidebarDefaultsWarning = (
  theme: Plugin.Context["theme"],
  label: string,
  onOpen: () => void,
): ReadonlyArray<JSX.Element> => [
  h("box", { height: 1 }),
  h(
    "box",
    { flexDirection: "row", gap: 1, minWidth: 0, onMouseUp: onOpen },
    h("text", { flexShrink: 0, fg: theme.text.feedback.warning.base }, "⚠"),
    h(
      "text",
      {
        fg: theme.text.muted,
        wrapMode: "none",
        truncate: true,
        flexGrow: 1,
        flexShrink: 1,
        minWidth: 0,
      },
      label,
    ),
  ),
];

export const sidebarSection = (input: {
  readonly theme: Plugin.Context["theme"];
  readonly open: () => boolean;
  readonly onToggle: () => void;
  readonly onOpenModal: () => void;
  readonly onOpenHistory: () => void;
  readonly rows: () => ReadonlyArray<Resolution>;
  readonly usingDefaults?: () => boolean;
  readonly warningText?: () => string;
  readonly method?: () => SelectionMethod["badge"];
}): JSX.Element => {
  const usingDefaults = () => input.usingDefaults?.() ?? false;
  const warningText = () => input.warningText?.() ?? `No ${FILE_NAME} — using defaults`;
  const method = () => input.method?.() ?? "Session";
  return show(
    () => input.rows().length > 0,
    () =>
      h(
        "box",
        { flexDirection: "column", width: "100%" },
        sidebarHeader({
          theme: input.theme,
          open: input.open,
          onToggle: input.onToggle,
          onOpenModal: input.onOpenModal,
          rows: input.rows,
          usingDefaults,
          method,
        }),
        h(
          "box",
          { flexDirection: "column", width: "100%" },
          show(
            () => input.open(),
            () =>
              h("box", { flexDirection: "column", width: "100%" }, () => {
                const defaults = usingDefaults();
                const items = input
                  .rows()
                  .map((row) => sidebarRow(input.theme, row, defaults, input.onOpenModal));
                return defaults
                  ? [
                      ...items,
                      ...sidebarDefaultsWarning(input.theme, warningText(), input.onOpenModal),
                    ]
                  : items;
              }),
          ),
        ),
        h("box", { height: 1 }),
        // The statistics row is a sibling of the rows box, not inside it, so a
        // click cannot race a collapse into a panel open, and it renders in
        // both the expanded and collapsed states so the panel stays reachable.
        h(
          "box",
          { flexDirection: "row", gap: 1, width: "100%", onMouseUp: input.onOpenHistory },
          h("text", { fg: input.theme.text.muted, flexShrink: 0 }, "⏱"),
          h("text", { fg: input.theme.text.muted, wrapMode: "none" }, "see routing statistics"),
        ),
      ),
  );
};
