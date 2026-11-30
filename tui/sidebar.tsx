import type { SessionMessageInfo } from "@opencode/client";
import type { Plugin } from "@opencode/plugin/tui";
import { TextAttributes } from "@opentui/core";
import type { JSX } from "@opentui/solid";
import { createSignal } from "solid-js";
import type { BladePanel } from "./blade.tsx";
import type { Tone } from "./blade-layout.ts";
import { h, show } from "./render.ts";

export const COMPACT_ROWS = 5;

export type SidebarRow = {
  readonly label: string;
  readonly value: string;
  readonly marker?: { readonly text: string; readonly tone?: Tone };
  readonly labelTone?: Tone;
  readonly valueTone?: Tone;
};

type Theme = Plugin.Context["theme"];

const toneColor = (theme: Theme, tone: Tone | undefined) =>
  tone === "muted" ? theme.text.muted : tone === "faint" ? theme.text.faint : theme.text.base;

const sidebarRow = (theme: Theme, row: SidebarRow): JSX.Element => {
  const label = h(
    "text",
    {
      fg: toneColor(theme, row.labelTone),
      wrapMode: "none",
      truncate: true,
      flexGrow: 1,
      flexShrink: 1,
      minWidth: 0,
    },
    row.label,
  );
  const left =
    row.marker === undefined
      ? label
      : h(
          "box",
          { flexDirection: "row", gap: 1, minWidth: 0, flexGrow: 1, flexShrink: 1 },
          h("text", { fg: toneColor(theme, row.marker.tone), flexShrink: 0 }, row.marker.text),
          label,
        );
  return h(
    "box",
    {
      flexDirection: "row",
      justifyContent: "space-between",
      width: "100%",
      gap: 1,
      minWidth: 0,
    },
    left,
    h(
      "text",
      { fg: toneColor(theme, row.valueTone ?? "muted"), wrapMode: "none", flexShrink: 0 },
      row.value,
    ),
  );
};

const sidebarHeader = (input: {
  readonly theme: Theme;
  readonly title: string;
  readonly open: () => boolean;
  readonly collapsedSummary: () => string;
  readonly onToggle: () => void;
}): JSX.Element =>
  h(
    "box",
    { flexDirection: "row", gap: 1, width: "100%", onMouseUp: input.onToggle },
    h("text", { fg: input.theme.text.base, flexShrink: 0 }, () => (input.open() ? "▼" : "▶")),
    h(
      "text",
      {
        fg: input.theme.text.base,
        attributes: TextAttributes.BOLD,
        wrapMode: "none",
        flexShrink: 0,
      },
      input.title,
    ),
    show(
      () => !input.open(),
      () =>
        h(
          "text",
          { fg: input.theme.text.muted, wrapMode: "none", flexShrink: 0 },
          () => `(${input.collapsedSummary()})`,
        ),
    ),
  );

const sidebarBody = (
  theme: Theme,
  rows: () => ReadonlyArray<SidebarRow>,
  limit: number,
): JSX.Element =>
  h("box", { flexDirection: "column", width: "100%" }, () => {
    const all = rows();
    const shown = all.slice(0, limit);
    const rest = all.length - shown.length;
    const items = shown.map((row) => sidebarRow(theme, row));
    if (rest <= 0) return items;
    return [
      ...items,
      h(
        "box",
        { flexDirection: "row", width: "100%" },
        h(
          "text",
          { fg: theme.text.faint, wrapMode: "none", truncate: true },
          `+${rest} more`,
        ),
      ),
    ];
  });

export const compactSidebar = (input: {
  readonly theme: Theme;
  readonly title: string;
  readonly actionLabel: string;
  readonly visible: () => boolean;
  readonly collapsedSummary: () => string;
  readonly rows: () => ReadonlyArray<SidebarRow>;
  readonly open: () => boolean;
  readonly onToggle: () => void;
  readonly onOpenPanel: () => void;
  readonly limit?: number;
}): JSX.Element =>
  show(input.visible, () =>
    h(
      "box",
      { flexDirection: "column", width: "100%" },
      sidebarHeader(input),
      show(
        () => input.open(),
        () => sidebarBody(input.theme, input.rows, input.limit ?? COMPACT_ROWS),
      ),
      h("box", { height: 1 }),
      h(
        "box",
        { flexDirection: "row", gap: 1, width: "100%", onMouseUp: input.onOpenPanel },
        h("text", { fg: input.theme.text.muted, flexShrink: 0 }, "⏱"),
        h("text", { fg: input.theme.text.muted, wrapMode: "none" }, input.actionLabel),
      ),
    ),
  );

export const registerSidebarPanel = (input: {
  readonly context: Plugin.Context;
  readonly panel: string;
  readonly viewKey: string;
  readonly sidebar: (slot: {
    readonly sessionID: () => string;
    readonly open: () => boolean;
    readonly onToggle: () => void;
    readonly onOpenPanel: () => void;
  }) => JSX.Element;
  readonly blade: (panel: BladePanel) => JSX.Element;
}): (() => void) => {
  const [view, setView] = input.context.storage.store(input.viewKey, {
    initial: { open: true },
  });
  const [open, setOpen] = createSignal(view.open ?? true);

  const stopSidebar = input.context.ui.slot({
    append: "sidebar.content",
    render: (slot) =>
      input.sidebar({
        sessionID: () => slot.sessionID,
        open,
        onToggle: () => {
          const next = !open();
          setOpen(next);
          void setView((held) => {
            held.open = next;
          }).catch(() => undefined);
        },
        onOpenPanel: () => {
          input.context.ui.panel.open(input.panel);
        },
      }),
  });

  const stopPanel = input.context.ui.slot({
    append: "session.panel",
    render: (panel) =>
      show(
        () => panel.name === input.panel,
        () => input.blade(panel),
      ),
  });

  return () => {
    stopPanel();
    stopSidebar();
  };
};

export function registerTranscriptSidebarPanel<Report>(input: {
  readonly context: Plugin.Context;
  readonly panel: string;
  readonly viewKey: string;
  readonly compute: (
    messages: ReadonlyArray<SessionMessageInfo>,
    boundary: string | undefined,
  ) => Report;
  readonly sidebar: (slot: {
    readonly report: () => Report;
    readonly open: () => boolean;
    readonly onToggle: () => void;
    readonly onOpenPanel: () => void;
  }) => JSX.Element;
  readonly blade: (panel: BladePanel) => JSX.Element;
}): () => void {
  return registerSidebarPanel({
    context: input.context,
    panel: input.panel,
    viewKey: input.viewKey,
    sidebar: (slot) =>
      input.sidebar({
        report: () => {
          const sessionID = slot.sessionID();
          const boundary = input.context.data.session.get(sessionID)?.revert?.messageID;
          return input.compute(input.context.data.session.message.list(sessionID), boundary);
        },
        open: slot.open,
        onToggle: slot.onToggle,
        onOpenPanel: slot.onOpenPanel,
      }),
    blade: input.blade,
  });
}
