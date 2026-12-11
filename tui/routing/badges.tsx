import { TextAttributes } from "@opentui/core";
import type { JSX } from "@opentui/solid";
import { createSignal } from "solid-js";
import { h, type Palette } from "../render.ts";

/**
 * The row badges the routing bands share: an info glyph that opens the
 * profile detail, a remove glyph, and the up/down movers. One file, one
 * hover rule, so the bands cannot drift apart.
 */

const hoverBadge = (input: {
  readonly colors: Palette;
  readonly width: number;
  readonly onPress: () => void;
  readonly glyph: string;
  readonly idle: () => unknown;
  readonly hover: () => unknown;
}): JSX.Element => {
  const [hovered, setHovered] = createSignal(false);
  return h(
    "box",
    {
      width: input.width,
      flexShrink: 0,
      flexDirection: "row",
      justifyContent: "center",
      backgroundColor: () => (hovered() ? input.colors.selectHoverBg : undefined),
      onMouseOver: () => setHovered(true),
      onMouseOut: () => setHovered(false),
      onMouseUp: input.onPress,
    },
    h(
      "text",
      {
        fg: () => (hovered() ? input.hover() : input.idle()),
        attributes: TextAttributes.BOLD,
        wrapMode: "none",
      },
      input.glyph,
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
    glyph: "ⓘ",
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
    glyph: "✕",
    idle: () => input.colors.muted,
    hover: () => input.colors.red,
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
