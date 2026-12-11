import { describe, expect, test } from "bun:test";
import type {
  JsonValue,
  SessionMessageAssistant,
  SessionMessageAssistantTool,
} from "@opencode/client";
import {
  assertScenario,
  observed,
  type SubagentCall,
  sessionUsage,
  subagentCalls,
} from "../observe";
import { loadScenario } from "../scenario";

const correction = await loadScenario(`${import.meta.dir}/../scenarios/correction.json`);
const newUnit = await loadScenario(`${import.meta.dir}/../scenarios/new-unit.json`);
const correctionGolden = await Bun.file(`${import.meta.dir}/../golden/correction.json`).json();
const newUnitGolden = await Bun.file(`${import.meta.dir}/../golden/new-unit.json`).json();

const part = (
  input: {
    readonly sessionID?: string;
    readonly output?: string;
    readonly at?: number;
  },
  index = 0,
): SessionMessageAssistantTool => {
  const args: Record<string, JsonValue> = {
    agent: "spectre",
    description: "task",
    prompt: "do it",
    ...(input.sessionID === undefined ? {} : { sessionID: input.sessionID }),
  };
  return {
    type: "tool",
    id: `call_${index}`,
    name: "subagent",
    time: { created: input.at ?? index },
    state: {
      status: "completed",
      input: args,
      content: [{ type: "text", text: "spawned" }],
      ...(input.output === undefined ? {} : { metadata: { sessionID: input.output } }),
    },
  };
};

const transcript = (
  parts: ReadonlyArray<SessionMessageAssistantTool>,
): ReadonlyArray<SessionMessageAssistant> =>
  parts.map((one, index) => ({
    id: `msg_${index}`,
    type: "assistant",
    agent: "spectre",
    model: { providerID: "mock", id: "resume" },
    time: { created: index },
    content: [one],
  }));

describe("the parent transcript yields the subagent calls", () => {
  test("a first call has an output id and no input id", () => {
    const calls = subagentCalls(transcript([part({ output: "ses_a" })]));
    expect(calls).toHaveLength(1);
    expect(calls[0]?.sessionID).toBeUndefined();
    expect(calls[0]?.outputSessionID).toBe("ses_a");
  });

  test("a resumed call carries the child id in its input", () => {
    const calls = subagentCalls(
      transcript([part({ output: "ses_a" }), part({ sessionID: "ses_a", output: "ses_a" })]),
    );
    expect(calls[1]?.sessionID).toBe("ses_a");
    expect(calls[1]?.outputSessionID).toBe("ses_a");
  });
});

const runOf = (calls: ReadonlyArray<SubagentCall>, files: Readonly<Record<string, string>>) =>
  observed({ scenario: correction, mode: "mock", model: "mock/resume", calls, files });

describe("the correction assertion can pass and fail", () => {
  const passing: Array<SubagentCall> = [
    { agent: "spectre", outputSessionID: "ses_a", status: "completed" },
    { agent: "spectre", sessionID: "ses_a", outputSessionID: "ses_a", status: "completed" },
  ];

  test("two calls on one child, with the final file, pass", () => {
    const run = runOf(passing, { "notes.txt": "alpha\nBETA-42\ngamma\nORCHID-42" });
    expect(assertScenario(correction, run)).toEqual([]);
  });

  test("a second call with no sessionID fails", () => {
    const run = runOf(
      [passing[0]!, { agent: "spectre", outputSessionID: "ses_b", status: "completed" }],
      { "notes.txt": "alpha\nBETA-42\ngamma\nORCHID-42" },
    );
    const findings = assertScenario(correction, run);
    expect(findings).toContain("call 2: no input sessionID, so the parent spawned a new child");
    expect(findings).toContain("child sessions: expected 1, got 2");
  });

  test("a second call on a different child fails", () => {
    const run = runOf(
      [
        passing[0]!,
        { agent: "spectre", sessionID: "ses_b", outputSessionID: "ses_b", status: "completed" },
      ],
      { "notes.txt": "alpha\nBETA-42\ngamma\nORCHID-42" },
    );
    expect(assertScenario(correction, run)).toContain(
      "call 2: the input sessionID is not the first child's id",
    );
  });

  test("a wrong file fails with the expected value", () => {
    const run = runOf(passing, { "notes.txt": "alpha\nbeta\ngamma" });
    expect(assertScenario(correction, run)).toContain(
      'notes.txt: expected "alpha\\nBETA-42\\ngamma\\nORCHID-42", got "alpha\\nbeta\\ngamma"',
    );
  });
});

describe("the new-unit assertion can pass and fail", () => {
  const files = { "a.txt": "alpha", "b.txt": "beta" };
  const first: SubagentCall = { agent: "spectre", outputSessionID: "ses_a", status: "completed" };

  test("two calls on two children pass", () => {
    const run = observed({
      scenario: newUnit,
      mode: "mock",
      model: "mock/resume",
      calls: [first, { agent: "spectre", outputSessionID: "ses_b", status: "completed" }],
      files,
    });
    expect(assertScenario(newUnit, run)).toEqual([]);
  });

  test("continuing the first child fails", () => {
    const run = observed({
      scenario: newUnit,
      mode: "mock",
      model: "mock/resume",
      calls: [
        first,
        { agent: "spectre", sessionID: "ses_a", outputSessionID: "ses_a", status: "completed" },
      ],
      files,
    });
    const findings = assertScenario(newUnit, run);
    expect(findings).toContain("call 2: continued the first child, but the unit is new");
    expect(findings).toContain("child sessions: expected 2, got 1");
  });
});

describe("sessionUsage and golden compatibility", () => {
  const assistantMsg = (
    tokens?: SessionMessageAssistant["tokens"],
    cost?: number,
  ): SessionMessageAssistant => ({
    id: "msg_u",
    type: "assistant",
    agent: "spectre",
    model: { providerID: "mock", id: "resume" },
    time: { created: 0 },
    content: [],
    ...(tokens === undefined ? {} : { tokens }),
    ...(cost === undefined ? {} : { cost }),
  });

  test("sessionUsage sums parent and child assistant messages cleanly", () => {
    const parent = [
      assistantMsg({ input: 100, output: 20, reasoning: 5, cache: { read: 30, write: 10 } }, 0.002),
      assistantMsg(),
    ];
    const childA = [
      assistantMsg({ input: 50, output: 15, reasoning: 0, cache: { read: 10, write: 0 } }, 0.001),
    ];
    const childB = [
      assistantMsg({ input: 25, output: 5, reasoning: 5, cache: { read: 0, write: 5 } }, 0.0005),
    ];

    expect(sessionUsage(parent, [childA, childB])).toEqual({
      input: 175,
      output: 40,
      reasoning: 10,
      cacheRead: 40,
      cacheWrite: 15,
      total: 280,
      cost: 0.0035,
    });
    expect(sessionUsage([])).toEqual({
      input: 0,
      output: 0,
      reasoning: 0,
      cacheRead: 0,
      cacheWrite: 0,
      total: 0,
      cost: 0,
    });
  });

  test("observed matches deterministic mock goldens when usage is omitted or zero", () => {
    const correctionCalls: Array<SubagentCall> = [
      { agent: "spectre", outputSessionID: "ses_a", status: "completed" },
      { agent: "spectre", sessionID: "ses_a", outputSessionID: "ses_a", status: "completed" },
    ];
    const zero = sessionUsage([assistantMsg()]);

    expect(
      observed({
        scenario: correction,
        mode: "mock",
        model: "mock/resume",
        calls: correctionCalls,
        files: { "notes.txt": "alpha\nBETA-42\ngamma\nORCHID-42" },
        usage: zero,
      }),
    ).toEqual(correctionGolden);

    expect(
      observed({
        scenario: newUnit,
        mode: "mock",
        model: "mock/resume",
        calls: [
          { agent: "spectre", outputSessionID: "ses_a", status: "completed" },
          { agent: "spectre", outputSessionID: "ses_b", status: "completed" },
        ],
        files: { "a.txt": "alpha", "b.txt": "beta" },
      }),
    ).toEqual(newUnitGolden);
  });

  test("observed attaches non-zero usage when provided", () => {
    const usage = sessionUsage([
      assistantMsg({ input: 10, output: 5, reasoning: 0, cache: { read: 0, write: 0 } }, 0.001),
    ]);
    const run = observed({
      scenario: correction,
      mode: "live",
      model: "opencode-go/deepseek-v4.1-flash#high",
      calls: [{ agent: "spectre", outputSessionID: "ses_a", status: "completed" }],
      files: { "notes.txt": "alpha\nBETA-42\ngamma\nORCHID-42" },
      usage,
    });
    expect(run.usage).toEqual(usage);
  });
});
