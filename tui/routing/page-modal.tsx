/**
 * The routing modal chrome: the dropdown and toggle controls, the tab and
 * row steppers, and the keyboard dispatcher. One cluster, so the modal's
 * chrome cannot drift apart from the modal that shows it.
 */

import { type KeyEvent, type RGBA, TextAttributes } from "@opentui/core";
import type { JSX } from "@opentui/solid";
import { createSignal } from "solid-js";
import { h, type Palette, trimPrefix } from "../render.ts";
import { DEFAULT_PROVIDER } from "./controls-models.tsx";
import type { TabId } from "./page-types.ts";
import { TABS } from "./page-types.ts";

export const selectControl = (input: {
  readonly colors: Palette;
  readonly width?: number;
  readonly flexGrow?: number;
  readonly value: string;
  readonly tone?: RGBA | undefined;
  readonly onOpen: () => void;
}): JSX.Element => {
  const [hovered, setHovered] = createSignal(false);
  const baseTone = input.tone ?? input.colors.text;
  return h(
    "box",
    {
      width: input.width,
      flexGrow: input.flexGrow,
      flexShrink: input.flexGrow !== undefined ? 1 : 0,
      flexBasis: input.flexGrow !== undefined && input.width === undefined ? 0 : undefined,
      minWidth: input.flexGrow !== undefined ? 0 : undefined,
      flexDirection: "row",
      justifyContent: "space-between",
      paddingLeft: 1,
      paddingRight: 1,
      backgroundColor: () => (hovered() ? input.colors.selectHoverBg : input.colors.insetBg),
      onMouseOver: () => setHovered(true),
      onMouseOut: () => setHovered(false),
      onMouseUp: input.onOpen,
    },
    h(
      "text",
      {
        fg: () => (hovered() ? input.colors.cyan : baseTone),
        flexGrow: 1,
        flexShrink: 1,
        flexBasis: 0,
        minWidth: 0,
        truncate: true,
        wrapMode: "none",
      },
      input.value,
    ),
    h(
      "text",
      {
        fg: input.colors.cyan,
        flexShrink: 0,
        wrapMode: "none",
      },
      " ▾",
    ),
  );
};

export const providerBar = (input: {
  readonly colors: Palette;
  readonly provider: string | undefined;
  readonly usingDefaults: boolean;
  readonly available: boolean;
  readonly onOpen: () => void;
}): JSX.Element => {
  const label =
    input.usingDefaults && input.provider !== undefined
      ? `${input.provider} (session)`
      : (input.provider ?? `${DEFAULT_PROVIDER} (default)`);
  const selectValue = input.available ? label : `${label} (unavailable)`;
  const selectWidth = Math.max(16, Math.min(36, selectValue.length + 4));

  return h(
    "box",
    {
      flexDirection: "row",
      justifyContent: "space-between",
      width: "100%",
    },
    h("text", { fg: input.colors.blue, truncate: true, wrapMode: "none" }, "Provider:"),
    selectControl({
      colors: input.colors,
      width: selectWidth,
      value: selectValue,
      tone: input.available ? input.colors.text : input.colors.warning,
      onOpen: input.onOpen,
    }),
  );
};

export const shortModelId = (value: string | undefined): string | undefined => {
  if (value === undefined) return undefined;
  const slash = value.indexOf("/");
  return slash === -1 ? value : value.slice(slash + 1);
};

const radioSpan = (fg: RGBA, bold: boolean, text: string): JSX.Element =>
  h("span", { style: { fg, attributes: bold ? TextAttributes.BOLD : TextAttributes.NONE } }, text);

const selectionSpans = (input: {
  readonly colors: Palette;
  readonly sessionModel: string | undefined;
  readonly jevModel: string | undefined;
  readonly enabled: boolean;
  readonly available: boolean;
}): ReadonlyArray<JSX.Element | string> => {
  const { colors, available, enabled } = input;
  const shortSession = shortModelId(input.sessionModel);
  const sessionLabel = shortSession ? `Session LLM (${shortSession})` : "Session LLM";
  const sessionActive = !available || !enabled;
  const jevActive = available && enabled;
  const sessionSpan = radioSpan(
    sessionActive ? colors.cyan : colors.muted,
    sessionActive,
    `${sessionActive ? "(●)" : "( )"} ${sessionLabel}`,
  );
  if (input.jevModel === undefined)
    return [
      sessionSpan,
      "   ",
      radioSpan(colors.disabled, false, "(○) JEV unavailable (no model)"),
    ];
  const shortJev = trimPrefix(input.jevModel, "opencode/");
  const jevSpan = radioSpan(
    !available ? colors.disabled : jevActive ? colors.green : colors.muted,
    jevActive,
    !available
      ? `(○) JEV unavailable (${shortJev})`
      : `${jevActive ? "(●)" : "( )"} JEV (${shortJev})`,
  );
  return [sessionSpan, "   ", jevSpan];
};

export const selectionBar = (input: {
  readonly colors: Palette;
  readonly sessionModel: string | undefined;
  readonly jevModel: string | undefined;
  readonly enabled: boolean;
  readonly available: boolean;
  readonly onToggle: () => void;
}): JSX.Element =>
  h(
    "box",
    {
      flexDirection: "row",
      justifyContent: "space-between",
      width: "100%",
      gap: 1,
      onMouseUp: input.onToggle,
    },
    h("text", { fg: input.colors.blue, flexShrink: 0, wrapMode: "none" }, "Profile selection:"),
    h(
      "text",
      { fg: input.colors.muted, flexShrink: 1, minWidth: 0, wrapMode: "word" },
      ...selectionSpans(input),
    ),
  );

export const TAB_DELTAS: Readonly<Record<string, number>> = { tab: 1, "]": 1, "[": -1 };
export const ROW_DELTAS: Readonly<Record<string, number>> = { down: 1, j: 1, up: -1, k: -1 };

export const stepTab = (current: TabId, delta: number): TabId => {
  const at = TABS.indexOf(current);
  const next = ((at === -1 ? 0 : at) + delta + TABS.length) % TABS.length;
  return TABS[next] ?? "configured";
};

export const stepRow = (current: number, total: number, delta: number): number =>
  total <= 0 ? 0 : (current + delta + total) % total;

export const dispatchModalKey = (
  event: KeyEvent,
  actions: {
    readonly saveAndClose: () => void;
    readonly close: () => void;
    readonly moveTab: (delta: number) => void;
    readonly moveRow: (delta: number) => void;
    readonly moveModel?: (delta: -1 | 1) => void;
    readonly addModel?: () => void;
    readonly removeModel?: () => void;
    readonly toggleProfile?: () => void;
    readonly openInfo?: () => void;
  },
): void => {
  const key = event.name || event.sequence || "";
  if (key === "return" || key === "enter") {
    event.preventDefault();
    actions.saveAndClose();
    return;
  }
  if (key === "escape") {
    event.preventDefault();
    actions.close();
    return;
  }
  if (key === "space" || event.sequence === " ") {
    event.preventDefault();
    actions.toggleProfile?.();
    return;
  }
  if (key === "+" || key === "kpplus" || event.sequence === "+" || (key === "=" && event.shift)) {
    event.preventDefault();
    actions.addModel?.();
    return;
  }
  if (
    key === "-" ||
    key === "kpminus" ||
    event.sequence === "-" ||
    key === "delete" ||
    key === "backspace" ||
    ((key === "x" || event.sequence === "x") && !event.ctrl && !event.meta && !event.super)
  ) {
    event.preventDefault();
    actions.removeModel?.();
    return;
  }
  if ((key === "i" || event.sequence === "i") && !event.ctrl && !event.meta && !event.super) {
    event.preventDefault();
    actions.openInfo?.();
    return;
  }
  const tabDelta = TAB_DELTAS[key] ?? (event.sequence ? TAB_DELTAS[event.sequence] : undefined);
  if (tabDelta !== undefined) {
    event.preventDefault();
    actions.moveTab(tabDelta);
    return;
  }
  if (key === "K" || (key === "k" && event.shift)) {
    event.preventDefault();
    actions.moveModel?.(-1);
    return;
  }
  if (key === "J" || (key === "j" && event.shift)) {
    event.preventDefault();
    actions.moveModel?.(1);
    return;
  }
  const rowDelta = ROW_DELTAS[key];
  if (rowDelta !== undefined) actions.moveRow(rowDelta);
};
