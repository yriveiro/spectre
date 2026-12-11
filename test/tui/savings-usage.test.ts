import { describe, expect, test } from "bun:test";
import type { SessionMessageInfo } from "@opencode/client";
import { formatSavingsPercent, savingsPercent, savingsUsage } from "../../tui/savings/usage.ts";

type AssistantMessage = Extract<SessionMessageInfo, { readonly type: "assistant" }>;
type ToolPart = Extract<AssistantMessage["content"][number], { readonly type: "tool" }>;

const completedTool = (
  id: string,
  name: string,
  input: Record<string, unknown>,
  text: string,
  metadata?: Record<string, unknown>,
): ToolPart =>
  ({
    type: "tool",
    id,
    name,
    time: { created: 1, ran: 2, completed: 3 },
    state: {
      status: "completed",
      input,
      content: [{ type: "text", text }],
      ...(metadata === undefined ? {} : { metadata }),
    },
  }) as unknown as ToolPart;

const assistant = (id: string, parts: ReadonlyArray<ToolPart>): SessionMessageInfo =>
  ({
    id,
    sessionID: "ses_1",
    type: "assistant",
    content: parts,
    time: { created: 1 },
  }) as unknown as SessionMessageInfo;

describe("savingsUsage", () => {
  test("seeds known token-cutting tools as empty rows when transcript has no hits", () => {
    const report = savingsUsage([]);
    expect(report.activeTools).toBe(0);
    expect(report.totals).toEqual({
      hits: 0,
      summarized: 0,
      escalated: 0,
      raw: 0,
      served: 0,
      saved: 0,
    });
    expect(report.tools.map((one) => one.label)).toEqual([
      "read shunt",
      "spectre_search",
      "biome",
      "python",
    ]);
    expect(report.tools.every((one) => one.hits === 0 && one.events.length === 0)).toBe(true);
  });

  test("accounts for read shunt summaries and escalated verbatim re-reads", () => {
    const messages = [
      assistant("m1", [
        completedTool("t1", "read", { path: "tui/blade.tsx" }, "[spectre:read-summary] ...", {
          spectreShunt: { bytesRaw: 40_000, bytesServed: 8_000 },
        }),
        completedTool("t2", "read", { path: "tui/blade.tsx" }, "x".repeat(4_000)),
        completedTool("t3", "read", { path: "tui/blade.tsx", offset: 1, limit: 20 }, "slice"),
        completedTool("t4", "read", { path: "small.ts" }, "tiny"),
      ]),
    ];

    const report = savingsUsage(messages);
    const shunt = report.tools.find((one) => one.id === "read-shunt");
    expect(shunt).toBeDefined();
    expect(shunt?.hits).toBe(2);
    expect(shunt?.summarized).toBe(1);
    expect(shunt?.escalated).toBe(1);
    expect(shunt?.raw).toBe(11_000);
    expect(shunt?.served).toBe(3_000);
    expect(shunt?.saved).toBe(8_000);
    expect(shunt?.events.map((one) => one.outcome)).toEqual(["saved", "escalated"]);
  });

  test("counts only the first reread as an escalation and clears escalation after an edit", () => {
    const messages = [
      assistant("m1", [
        completedTool("t1", "read", { path: "./tui/blade.tsx" }, "summary", {
          spectreShunt: { bytesRaw: 16_000, bytesServed: 4_000 },
        }),
        completedTool("t2", "read", { path: "tui/blade.tsx" }, "x".repeat(4_000)),
        completedTool("t3", "read", { path: "tui/blade.tsx" }, "x".repeat(4_000)),
        completedTool("t4", "read", { path: "tui/index.tsx" }, "summary", {
          spectreShunt: { bytesRaw: 12_000, bytesServed: 4_000 },
        }),
        completedTool("t5", "edit", { path: "tui/index.tsx" }, "edited"),
        completedTool("t6", "read", { path: "tui/index.tsx" }, "x".repeat(4_000)),
      ]),
    ];

    const report = savingsUsage(messages);
    const shunt = report.tools.find((one) => one.id === "read-shunt");
    expect(shunt?.summarized).toBe(2);
    expect(shunt?.escalated).toBe(1);
    expect(shunt?.hits).toBe(3);
  });

  test("accounts for rerouted ripgrep parts whose output carries the spectre_search sentinel", () => {
    const messages = [
      assistant("m1", [
        completedTool(
          "r1",
          "ripgrep",
          { pattern: "compactSidebar" },
          `[spectre_search] this ripgrep was a code search\n<ctx est_tokens="1200" withheld_bytes="8000"></ctx>`,
        ),
      ]),
    ];

    const report = savingsUsage(messages);
    const search = report.tools.find((one) => one.id === "spectre_search");
    expect(search?.hits).toBe(1);
    expect(search?.saved).toBe(2_000);
    expect(search?.served).toBe(1_200);
  });

  test("handles execute arrays, trailing warnings, and leaves ambiguous mixed calls unattributed", () => {
    const messages = [
      assistant("m1", [
        completedTool(
          "e1",
          "execute",
          { code: "Promise.allSettled(...)" },
          `${JSON.stringify([
            {
              status: "fulfilled",
              value: { output: "ok", saved_tokens: 1000, savings_percent: 50 },
            },
            {
              status: "fulfilled",
              value: { output: "ok", saved_tokens: 2000, savings_percent: 50 },
            },
          ])}\nWarnings: none`,
          {
            toolCalls: [
              { tool: "biome.biome_check", input: { paths: ["a.ts"] } },
              { tool: "biome.biome_lint", input: { paths: ["b.ts"] } },
            ],
          },
        ),
        completedTool(
          "e2",
          "execute",
          { code: "mixed" },
          JSON.stringify({ output: "ok", saved_tokens: 800, savings_percent: 40 }),
          {
            toolCalls: [
              { tool: "atlassian.getIssue", input: {} },
              { tool: "python.ruff_check", input: {} },
            ],
          },
        ),
      ]),
    ];

    const report = savingsUsage(messages);
    const biome = report.tools.find((one) => one.id === "biome");
    const atlassian = report.tools.find((one) => one.id === "atlassian");
    const exec = report.tools.find((one) => one.id === "execute");
    expect(biome?.hits).toBe(2);
    expect(biome?.saved).toBe(3000);
    expect(atlassian).toBeUndefined();
    expect(exec?.hits).toBe(1);
    expect(exec?.saved).toBe(800);
  });

  test("accounts for spectre_search withheld_bytes and pass-through calls", () => {
    const messages = [
      assistant("m1", [
        completedTool(
          "s1",
          "spectre_search",
          { query: "sidebar slot" },
          `<ctx task="sidebar slot" est_tokens="2000" withheld_bytes="12000"></ctx>`,
        ),
        completedTool(
          "s2",
          "spectre_search",
          { pattern: "blade" },
          `[spectre_search] rerouted\n<grep est_tokens="500"></grep>`,
        ),
      ]),
    ];

    const report = savingsUsage(messages);
    const search = report.tools.find((one) => one.id === "spectre_search");
    expect(search?.hits).toBe(2);
    expect(search?.summarized).toBe(1);
    expect(search?.saved).toBe(3_000);
    expect(search?.served).toBe(2_500);
    expect(search?.raw).toBe(5_500);
    expect(search?.events.map((one) => one.outcome)).toEqual(["saved", "pass-through"]);
  });

  test("accounts for direct and code-mode execute tools returning saved_tokens", () => {
    const messages = [
      assistant("m1", [
        completedTool(
          "b1",
          "biome_biome_check",
          { paths: ["tui/"] },
          JSON.stringify({ output: "ok", exit_code: 0, saved_tokens: 3000, savings_percent: 60 }),
        ),
        completedTool(
          "e1",
          "execute",
          { code: "await tools.python.ruff_check({ paths: ['src/'] })" },
          JSON.stringify({
            output: "clean",
            exit_code: 0,
            saved_tokens: 1500,
            savings_percent: 50,
          }),
          { toolCalls: [{ tool: "python.ruff_check", input: { paths: ["src/"] } }] },
        ),
      ]),
    ];

    const report = savingsUsage(messages);
    expect(report.activeTools).toBe(2);
    expect(report.tools[0]?.id).toBe("biome");
    expect(report.tools[0]?.saved).toBe(3000);
    expect(report.tools[0]?.raw).toBe(5000);
    expect(report.tools[0]?.served).toBe(2000);
    expect(report.tools[1]?.id).toBe("python");
    expect(report.tools[1]?.saved).toBe(1500);
    expect(report.tools[1]?.raw).toBe(3000);
    expect(report.tools[2]?.hits).toBe(0);
    expect(report.tools[3]?.hits).toBe(0);
  });

  test("cuts accounting at the session revert boundary", () => {
    const messages = [
      assistant("m1", [
        completedTool("t1", "read", { path: "a.ts" }, "summary", {
          spectreShunt: { bytesRaw: 8000, bytesServed: 2000 },
        }),
      ]),
      assistant("m2", [
        completedTool("t2", "read", { path: "b.ts" }, "summary", {
          spectreShunt: { bytesRaw: 8000, bytesServed: 2000 },
        }),
      ]),
    ];

    const report = savingsUsage(messages, "m2");
    expect(report.totals.hits).toBe(1);
    expect(report.totals.saved).toBe(1500);
  });

  test("formats percentages cleanly for empty, zero, and positive rows", () => {
    expect(savingsPercent(0, 0)).toBe(0);
    expect(savingsPercent(1000, 740)).toBe(74);
    expect(formatSavingsPercent(0, 0, 0)).toBe("—");
    expect(formatSavingsPercent(1, 500, 0)).toBe("0%");
    expect(formatSavingsPercent(2, 1000, 740)).toBe("-74%");
  });
});
