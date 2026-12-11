import { TextAttributes } from "@opentui/core";
import type { JSX } from "@opentui/solid";
import { createSignal } from "solid-js";
import { h, type Palette } from "../render.ts";

/**
 * The row badges the routing bands share: an info glyph that opens the
 * profile detail, a remove glyph, the enable toggle, and the up/down movers.
 * One file, one hover rule, so the bands cannot drift apart.
 */

const hoverBadge = (input: {
  readonly colors: Palette;
  readonly width: number;
  readonly onPress: () => void;
  readonly label: string;
  readonly idle: () => unknown;
  readonly hover: () => unknown;
  readonly bold?: boolean | undefined;
  readonly center?: boolean | undefined;
}): JSX.Element => {
  const [hovered, setHovered] = createSignal(false);
  return h(
    "box",
    {
      width: input.width,
      flexShrink: 0,
      flexDirection: "row",
      ...(input.center === false ? {} : { justifyContent: "center" }),
      backgroundColor: () => (hovered() ? input.colors.selectHoverBg : undefined),
      onMouseOver: () => setHovered(true),
      onMouseOut: () => setHovered(false),
      onMouseUp: input.onPress,
    },
    h(
      "text",
      {
        fg: () => (hovered() ? input.hover() : input.idle()),
        attributes: (input.bold ?? true) ? TextAttributes.BOLD : TextAttributes.NONE,
        wrapMode: "none",
      },
      input.label,
    ),
  );
};

export const infoBadge = (input: {
  readonly colors: Palette;
  readonly width: number;
  readonly onOpen: () => void;
}): JSX.Element =>
  hoverBadge({
    colors: input.colors,
    width: input.width,
    onPress: input.onOpen,
    label: "ⓘ",
    idle: () => input.colors.teal,
    hover: () => input.colors.cyan,
  });

export const removeBadge = (input: {
  readonly colors: Palette;
  readonly width: number;
  readonly onRemove: () => void;
}): JSX.Element =>
  hoverBadge({
    colors: input.colors,
    width: input.width,
    onPress: input.onRemove,
    label: "✕",
    idle: () => input.colors.muted,
    hover: () => input.colors.red,
  });

export const statusToggleBadge = (input: {
  readonly colors: Palette;
  readonly width: number;
  readonly enabled: boolean;
  readonly onToggle: () => void;
}): JSX.Element =>
  hoverBadge({
    colors: input.colors,
    width: input.width,
    onPress: input.onToggle,
    label: input.enabled ? "[●] On" : "[ ] Off",
    idle: () => (input.enabled ? input.colors.green : input.colors.muted),
    hover: () => input.colors.cyan,
    bold: input.enabled,
    center: false,
  });

export const moveBadges = (input: {
  readonly colors: Palette;
  readonly onUp: () => void;
  readonly onDown: () => void;
}): JSX.Element =>
  h(
    "box",
    {
      flexShrink: 0,
      flexDirection: "row",
      columnGap: 1,
    },
    h("text", { fg: input.colors.muted, wrapMode: "none", onMouseUp: input.onUp }, "↑"),
    h("text", { fg: input.colors.muted, wrapMode: "none", onMouseUp: input.onDown }, "↓"),
  );
