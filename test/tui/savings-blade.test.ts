import { describe, expect, test } from "bun:test";
import type { SessionMessageInfo } from "@opencode/client";
import type { Plugin } from "@opencode/plugin/tui";
import { RGBA } from "@opentui/core";
import { testRender } from "@opentui/solid";
import { savingsBlade } from "../../tui/savings/blade.tsx";

const BASE = RGBA.fromInts(220, 224, 232, 255);
const MUTED = RGBA.fromInts(140, 148, 160, 255);
const FAINT = RGBA.fromInts(92, 100, 112, 255);

const makeMessages = (): ReadonlyArray<SessionMessageInfo> =>
  [
    {
      id: "m1",
      sessionID: "ses_1",
      type: "assistant",
      time: { created: 1 },
      content: [
        {
          type: "tool",
          id: "t1",
          name: "read",
          time: { created: 1, ran: 2, completed: 3 },
          state: {
            status: "completed",
            input: { path: "tui/routing/controller.tsx" },
            content: [{ type: "text", text: "[spectre:read-summary]" }],
            metadata: { spectreShunt: { bytesRaw: 40_000, bytesServed: 8_000 } },
          },
        },
        {
          type: "tool",
          id: "t2",
          name: "read",
          time: { created: 4, ran: 5, completed: 6 },
          state: {
            status: "completed",
            input: { path: "tui/routing/controller.tsx" },
            content: [{ type: "text", text: "x".repeat(4_000) }],
          },
        },
      ],
    },
  ] as unknown as ReadonlyArray<SessionMessageInfo>;

const makeContext = (messages: ReadonlyArray<SessionMessageInfo>): Plugin.Context =>
  ({
    theme: {
      text: { base: BASE, muted: MUTED, faint: FAINT },
      border: { base: FAINT },
    },
    data: {
      session: {
        get: () => ({ id: "ses_1", title: "fix-sidebar-metrics" }),
        message: { list: () => messages },
      },
    },
    keymap: {
      layer: () => () => {},
      shortcuts: () => [],
    },
  }) as unknown as Plugin.Context;

describe("savings blade", () => {
  test("renders seeded empty rows, underneath detail table, and legend without inline expand", async () => {
    const context = makeContext(makeMessages());
    const setup = await testRender(
      () =>
        savingsBlade({
          context,
          panel: {
            name: "spectre.savings",
            sessionID: "ses_1",
            width: 72,
            focused: true,
            close: () => {},
          },
        }),
      { width: 72, height: 32 },
    );
    await setup.renderOnce();

    const frame = setup.captureCharFrame();
    expect(frame).toContain("Savings breakdown");
    expect(frame).toContain("fix-sidebar-metrics");
    expect(frame).toContain("▌ read shunt");
    expect(frame).toContain("spectre_search");
    expect(frame).toContain("biome");
    expect(frame).toContain("python");
    expect(frame).toContain("—");
    expect(frame).toContain("Σ 1/4 tools · 2 hits · 8K saved (-73%)");
    expect(frame).toContain("▼ read shunt · 2 hits");
    expect(frame).toContain("✓ tui/routing/controller.tsx");
    expect(frame).toContain("↑ tui/routing/controller.tsx");
    expect(frame).toContain("✓ saved · ↑ escalated · · pass-through");
    expect(frame).toContain("↑↓ select · ←→ nested · esc close (escape)");
    expect(frame).not.toContain("↵ expand");

    await setup.dispose();
  });

  test("renders all seeded empty rows and hides underneath detail block when selected row has zero hits", async () => {
    const context = makeContext([]);
    const setup = await testRender(
      () =>
        savingsBlade({
          context,
          panel: {
            name: "spectre.savings",
            sessionID: "ses_1",
            width: 72,
            focused: true,
            close: () => {},
          },
        }),
      { width: 72, height: 24 },
    );
    await setup.renderOnce();

    const frame = setup.captureCharFrame();
    expect(frame).toContain("▌ read shunt");
    expect(frame).toContain("spectre_search");
    expect(frame).toContain("biome");
    expect(frame).toContain("python");
    expect(frame).toContain("Σ 0/4 tools · 0 hits · 0 saved");
    expect(frame).not.toContain("▼ read shunt");
    expect(frame).not.toContain("█");

    await setup.dispose();
  });

  test("keeps the marker legend visible at narrow width even with a long target path", async () => {
    const longPath =
      "/Users/example/Development/workspace/packages/deeply/nested/module/controller.tsx";
    const messages = [
      {
        id: "m1",
        sessionID: "ses_1",
        type: "assistant",
        time: { created: 1 },
        content: [
          {
            type: "tool",
            id: "t1",
            name: "read",
            time: { created: 1, ran: 2, completed: 3 },
            state: {
              status: "completed",
              input: { path: longPath },
              content: [{ type: "text", text: "[spectre:read-summary]" }],
              metadata: { spectreShunt: { bytesRaw: 40_000, bytesServed: 8_000 } },
            },
          },
        ],
      },
    ] as unknown as ReadonlyArray<SessionMessageInfo>;

    const context = makeContext(messages);
    const setup = await testRender(
      () =>
        savingsBlade({
          context,
          panel: {
            name: "spectre.savings",
            sessionID: "ses_1",
            width: 44,
            focused: true,
            close: () => {},
          },
        }),
      { width: 44, height: 30 },
    );
    await setup.renderOnce();

    const frame = setup.captureCharFrame();
    expect(frame).toContain("✓ saved");
    expect(frame).toContain("↑ escalated");

    await setup.dispose();
  });
});
