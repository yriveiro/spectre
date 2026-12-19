import { afterEach, describe, expect, test } from "bun:test";
import type { Plugin } from "@opencode/plugin/effect";
import { Session } from "@opencode/schema/session";
import { Effect, type Schema } from "effect";
import { ripwire } from "../../tools/definitions/search";
import { MAP_USAGE, REVIEW_USAGE } from "../../tools/definitions/search/contract";
import { clearLegendSeen, legendSeenFile } from "../../tools/definitions/search/legend";
import { recordsOf } from "../../tools/definitions/search/measure";
import { memoriesOf } from "../../tools/definitions/search/state";
import { capUtf8, viewOutcomeOf, viewPlanOf } from "../../tools/definitions/search/views";
import {
  cleanupDirs,
  makeBin,
  makeStorage,
  PROJECT,
  readingContext,
  tempDir,
  toolContext,
  withBinary,
} from "./host";

afterEach(cleanupDirs);

const byteLength = (text: string): number => new TextEncoder().encode(text).byteLength;
const planOf = (input: Record<string, unknown>) => viewPlanOf(input as never);

interface ViewCase {
  readonly input: Record<string, unknown>;
  readonly action: "review" | "map";
  readonly verb: string;
  readonly flags: ReadonlyArray<string>;
}

const PURE_VALID: ReadonlyArray<ViewCase> = [
  {
    input: { action: "review", verb: "pr-context" },
    action: "review",
    verb: "pr-context",
    flags: ["--pr-context"],
  },
  {
    input: { action: "review", verb: "pr-context", base: "HEAD~1" },
    action: "review",
    verb: "pr-context",
    flags: ["--pr-context=HEAD~1"],
  },
  {
    input: { action: "review", verb: "merge-scout", refs: ["main", "feature/x"] },
    action: "review",
    verb: "merge-scout",
    flags: ["--merge-scout=main,feature/x"],
  },
  {
    input: {
      action: "review",
      verb: "plan-lanes",
      lanes: 2,
      task: "split search tool actions",
    },
    action: "review",
    verb: "plan-lanes",
    flags: ["--plan-lanes=2", "--task=split search tool actions"],
  },
  {
    input: { action: "map", verb: "report" },
    action: "map",
    verb: "report",
    flags: ["--report"],
  },
  {
    input: { action: "map", verb: "mermaid" },
    action: "map",
    verb: "mermaid",
    flags: ["--mermaid"],
  },
  {
    input: { action: "map", verb: "communities" },
    action: "map",
    verb: "communities",
    flags: ["--communities"],
  },
  {
    input: { action: "map", verb: "zoom" },
    action: "map",
    verb: "zoom",
    flags: ["--zoom"],
  },
  {
    input: { action: "map", verb: "zoom", depth: 1 },
    action: "map",
    verb: "zoom",
    flags: ["--zoom=1"],
  },
  {
    input: { action: "map", verb: "owners" },
    action: "map",
    verb: "owners",
    flags: ["--owners"],
  },
  {
    input: { action: "map", verb: "owners", symbol: "apply" },
    action: "map",
    verb: "owners",
    flags: ["--owners=apply"],
  },
  {
    input: { action: "map", verb: "tree" },
    action: "map",
    verb: "tree",
    flags: ["--tree"],
  },
];

const HANDLER_VALID: ReadonlyArray<ViewCase> = [
  {
    input: { action: "review", verb: "pr-context", base: "HEAD~1" },
    action: "review",
    verb: "pr-context",
    flags: ["--pr-context=HEAD~1"],
  },
  {
    input: { action: "review", verb: "merge-scout", refs: ["main", "feature/x"] },
    action: "review",
    verb: "merge-scout",
    flags: ["--merge-scout=main,feature/x"],
  },
  {
    input: {
      action: "review",
      verb: "plan-lanes",
      lanes: 2,
      task: "split search tool actions",
    },
    action: "review",
    verb: "plan-lanes",
    flags: ["--plan-lanes=2", "--task=split search tool actions"],
  },
  {
    input: { action: "map", verb: "report" },
    action: "map",
    verb: "report",
    flags: ["--report"],
  },
  {
    input: { action: "map", verb: "mermaid" },
    action: "map",
    verb: "mermaid",
    flags: ["--mermaid"],
  },
  {
    input: { action: "map", verb: "communities" },
    action: "map",
    verb: "communities",
    flags: ["--communities"],
  },
  {
    input: { action: "map", verb: "zoom", depth: 1 },
    action: "map",
    verb: "zoom",
    flags: ["--zoom=1"],
  },
  {
    input: { action: "map", verb: "owners", symbol: "apply" },
    action: "map",
    verb: "owners",
    flags: ["--owners=apply"],
  },
  {
    input: { action: "map", verb: "tree" },
    action: "map",
    verb: "tree",
    flags: ["--tree"],
  },
];

interface ViewOutput {
  readonly action?: string;
  readonly verb?: string;
  readonly status?: string;
  readonly bytes?: number;
  readonly truncated?: boolean;
  readonly answer?: string;
  readonly commands?: ReadonlyArray<string>;
  readonly summary?: string;
}

const runView = async (
  ctx: Plugin.Context,
  input: Record<string, unknown>,
  session: string,
  id: string = "call_view",
) => {
  const result = await Effect.runPromise(
    ripwire(ctx).execute(input as never, toolContext(session, id)),
  );
  const output = result.output as ViewOutput | undefined;
  if (output === undefined) throw new Error("expected view output");
  return { result, output };
};

const spawnOutcome = (overrides?: {
  readonly ok?: boolean;
  readonly code?: number;
  readonly stdout?: string;
  readonly stderr?: string;
  readonly timedOut?: boolean;
}) => ({
  ok: overrides?.ok ?? true,
  code: overrides?.code ?? 0,
  stdout: overrides?.stdout ?? "",
  stderr: overrides?.stderr ?? "",
  timedOut: overrides?.timedOut ?? false,
});

describe("viewPlanOf validation and argv flags", () => {
  test("builds the exact flags for all nine verbs and never adds --json", () => {
    for (const entry of PURE_VALID) {
      const plan = planOf(entry.input);
      if (!plan.ok) throw new Error(`expected a valid plan: ${plan.message}`);
      expect(plan.action).toBe(entry.action);
      expect(plan.verb).toBe(entry.verb);
      expect(plan.flags).toEqual(entry.flags);
      expect(plan.flags).not.toContain("--json");
    }
  });

  test("accepts the probed valid boundaries for lanes, depth and symbol", () => {
    const cases: ReadonlyArray<Record<string, unknown>> = [
      { action: "review", verb: "plan-lanes", lanes: 16, task: "edge lanes" },
      { action: "map", verb: "zoom", depth: 99 },
      { action: "map", verb: "owners", symbol: "parseAffected" },
    ];
    for (const input of cases) {
      const plan = planOf(input);
      if (!plan.ok) throw new Error(`expected a valid plan: ${plan.message}`);
      expect(plan.ok).toBe(true);
    }
  });

  test("refuses a missing, unknown, or cross-family verb naming REVIEW_USAGE or MAP_USAGE", () => {
    const cases: ReadonlyArray<{
      readonly input: Record<string, unknown>;
      readonly action: "review" | "map";
      readonly usage: string;
    }> = [
      { input: { action: "review" }, action: "review", usage: REVIEW_USAGE },
      { input: { action: "map" }, action: "map", usage: MAP_USAGE },
      { input: { action: "review", verb: "nope" }, action: "review", usage: REVIEW_USAGE },
      { input: { action: "map", verb: "nope" }, action: "map", usage: MAP_USAGE },
      { input: { action: "review", verb: "mermaid" }, action: "review", usage: REVIEW_USAGE },
      { input: { action: "map", verb: "pr-context" }, action: "map", usage: MAP_USAGE },
    ];
    for (const entry of cases) {
      const plan = planOf(entry.input);
      expect(plan.ok).toBe(false);
      if (plan.ok) throw new Error("expected an invalid plan");
      expect(plan.action).toBe(entry.action);
      expect(plan.message).toContain(entry.usage);
    }
  });

  test("refuses irrelevant fields, paths/range/partition, and bad values naming usage", () => {
    const cases: Array<{
      readonly input: Record<string, unknown>;
      readonly usage: string;
    }> = [];
    const add = (input: Record<string, unknown>) => {
      const action = input.action as "review" | "map";
      cases.push({ input, usage: action === "review" ? REVIEW_USAGE : MAP_USAGE });
    };

    add({ action: "review", verb: "pr-context", refs: ["main"] });
    add({ action: "review", verb: "pr-context", lanes: 2, task: "x" });
    add({ action: "review", verb: "pr-context", symbol: "apply" });
    add({ action: "review", verb: "pr-context", depth: 1 });
    add({ action: "review", verb: "pr-context", paths: ["a.ts"] });
    add({ action: "review", verb: "pr-context", range: "main..HEAD" });
    add({ action: "review", verb: "pr-context", partition: 2 });
    add({ action: "review", verb: "merge-scout", base: "HEAD~1" });
    add({ action: "review", verb: "merge-scout", lanes: 2, task: "x" });
    add({ action: "review", verb: "plan-lanes", base: "HEAD~1", lanes: 2, task: "x" });
    add({ action: "review", verb: "plan-lanes", refs: ["main"], lanes: 2, task: "x" });
    add({ action: "review", verb: "plan-lanes", symbol: "apply", lanes: 2, task: "x" });
    add({ action: "review", verb: "plan-lanes", depth: 1, lanes: 2, task: "x" });
    add({ action: "review", verb: "plan-lanes", lanes: 2 });
    add({ action: "review", verb: "plan-lanes", task: "x" });
    add({ action: "review", verb: "merge-scout" });
    add({ action: "map", verb: "report", base: "HEAD~1" });
    add({ action: "map", verb: "report", paths: ["a.ts"] });
    add({ action: "map", verb: "report", range: "main..HEAD" });
    add({ action: "map", verb: "report", partition: 2 });
    add({ action: "map", verb: "report", task: "x" });
    add({ action: "map", verb: "mermaid", refs: ["main"] });
    add({ action: "map", verb: "communities", lanes: 2, task: "x" });
    add({ action: "map", verb: "zoom", symbol: "apply" });
    add({ action: "map", verb: "owners", depth: 1 });
    add({ action: "map", verb: "tree", base: "HEAD~1" });

    for (const base of ["", "   ", "main HEAD", "a,b", "main..HEAD", "-x"]) {
      add({ action: "review", verb: "pr-context", base });
    }
    for (const refs of [[], [""], ["main", "a b"], ["a,b"], ["main..HEAD"], ["-x"]]) {
      add({ action: "review", verb: "merge-scout", refs });
    }
    for (const lanes of [1, 17, 2.5, 0, -1]) {
      add({ action: "review", verb: "plan-lanes", lanes, task: "x" });
    }
    for (const task of ["", "   "]) {
      add({ action: "review", verb: "plan-lanes", lanes: 2, task });
    }
    for (const depth of [0, -1, 1.5]) {
      add({ action: "map", verb: "zoom", depth });
    }
    for (const symbol of ["", "   ", "apply\nnow", "apply\rnow"]) {
      add({ action: "map", verb: "owners", symbol });
    }

    for (const entry of cases) {
      const plan = planOf(entry.input);
      expect(plan.ok).toBe(false);
      if (plan.ok) throw new Error(`expected invalid plan for ${JSON.stringify(entry.input)}`);
      expect(plan.message).toContain(entry.usage);
    }
  });
});

describe("capUtf8 truncation", () => {
  test("keeps text within the limit and reports exact byte lengths", () => {
    expect(capUtf8("hello")).toEqual({
      answer: "hello",
      bytes: 5,
      truncated: false,
      totalBytes: 5,
    });
    const exact = "x".repeat(32_000);
    expect(capUtf8(exact)).toEqual({
      answer: exact,
      bytes: 32_000,
      truncated: false,
      totalBytes: 32_000,
    });
    const over = "x".repeat(32_001);
    expect(capUtf8(over)).toEqual({
      answer: "x".repeat(32_000),
      bytes: 32_000,
      truncated: true,
      totalBytes: 32_001,
    });
  });

  test("backs off over a cut multi-byte sequence so the answer stays valid UTF-8", () => {
    const twoByte = `a${"é".repeat(4)}`;
    const cutTwo = capUtf8(twoByte, 4);
    expect(cutTwo).toEqual({
      answer: "aé",
      bytes: 3,
      truncated: true,
      totalBytes: byteLength(twoByte),
    });
    expect(byteLength(cutTwo.answer)).toBe(cutTwo.bytes);

    const fourByte = "😀😀";
    const cutFour = capUtf8(fourByte, 5);
    expect(cutFour).toEqual({
      answer: "😀",
      bytes: 4,
      truncated: true,
      totalBytes: byteLength(fourByte),
    });
    expect(byteLength(cutFour.answer)).toBe(cutFour.bytes);
  });
});

describe("viewOutcomeOf maps spawn outcomes to results", () => {
  test("exit 0 non-empty is ok with bytes, commands, and summary", () => {
    const command = "/bin/ripwire /root --pr-context=HEAD~1";
    const answer = "<pr-context/>";
    const result = viewOutcomeOf({
      action: "review",
      verb: "pr-context",
      outcome: spawnOutcome({ stdout: answer }),
      command,
    });
    expect(result).toMatchObject({
      action: "review",
      verb: "pr-context",
      status: "ok",
      bytes: byteLength(answer),
      answer,
      commands: [command],
    });
    expect(result.summary).toContain("ripwire review pr-context (ok)");
    expect(result.summary).toContain(`bytes=${byteLength(answer)}`);
    expect("truncated" in result).toBe(false);
  });

  test("a cut answer is partial with truncated true and the total in the summary", () => {
    const command = "/bin/ripwire /root --mermaid";
    const result = viewOutcomeOf({
      action: "map",
      verb: "mermaid",
      outcome: spawnOutcome({ stdout: "abcdefgh" }),
      command,
      limit: 5,
    });
    expect(result).toMatchObject({
      action: "map",
      verb: "mermaid",
      status: "partial",
      bytes: 5,
      truncated: true,
      answer: "abcde",
      commands: [command],
    });
    expect(result.summary).toContain("truncated from 8");
  });

  test("exit 0 empty stdout is partial and says it returned no answer", () => {
    const command = "/bin/ripwire /root --tree";
    const result = viewOutcomeOf({
      action: "map",
      verb: "tree",
      outcome: spawnOutcome(),
      command,
    });
    expect(result).toMatchObject({
      action: "map",
      verb: "tree",
      status: "partial",
      bytes: 0,
      answer: "",
      commands: [command],
    });
    expect(result.summary).toContain("returned no answer");
    expect("truncated" in result).toBe(false);
  });

  test("a nonzero exit is refused with stderr in the summary and an empty answer", () => {
    const command = "/bin/ripwire /root --report";
    const result = viewOutcomeOf({
      action: "map",
      verb: "report",
      outcome: spawnOutcome({ code: 1, stdout: "ignored", stderr: "view failed\n" }),
      command,
    });
    expect(result).toMatchObject({
      action: "map",
      verb: "report",
      status: "refused",
      bytes: 0,
      answer: "",
      commands: [command],
    });
    expect(result.summary).toContain("view failed");
    expect(result.summary).not.toContain("ignored");
  });

  test("a timeout is partial and keeps the command, while a spawn error is refused", () => {
    const command = "/bin/ripwire /root --owners";
    const timedOut = viewOutcomeOf({
      action: "map",
      verb: "owners",
      outcome: spawnOutcome({ ok: false, code: -1, timedOut: true }),
      command,
    });
    expect(timedOut).toMatchObject({
      action: "map",
      verb: "owners",
      status: "partial",
      bytes: 0,
      answer: "",
      commands: [command],
    });
    expect(timedOut.summary).toContain("did not answer within 20000ms.");

    const spawnError = viewOutcomeOf({
      action: "review",
      verb: "merge-scout",
      outcome: spawnOutcome({ ok: false, code: -1, stderr: "spawn ENOENT" }),
      command: "/bin/ripwire /root --merge-scout=main",
    });
    expect(spawnError).toMatchObject({
      action: "review",
      verb: "merge-scout",
      status: "refused",
      bytes: 0,
      answer: "",
      commands: ["/bin/ripwire /root --merge-scout=main"],
    });
    expect(spawnError.summary).toContain("spawn ENOENT");
  });

  test("an absent message yields absent with an empty answer and no commands", () => {
    const message = "ripwire is version 0.7.1, older than 0.7.2. Run ripwire --doctor.";
    const result = viewOutcomeOf({
      action: "map",
      verb: "zoom",
      outcome: spawnOutcome(),
      command: "",
      absent: message,
    });
    expect(result).toMatchObject({
      action: "map",
      verb: "zoom",
      status: "absent",
      bytes: 0,
      answer: "",
      commands: [],
    });
    expect(result.summary).toContain(message);
    expect("truncated" in result).toBe(false);
  });
});

describe("ripwire review and map handler", () => {
  test("each of the nine verbs spawns its exact argv and reports commands, bytes, answer, summary, and content", async () => {
    const dir = tempDir();
    const log = `${dir}/views.log`;
    const answer = "view-answer";
    const bin = await makeBin(`#!/bin/sh
if [ "$1" = "--version" ]; then
  echo "ripwire 0.7.2 (Release, built_from=test)"
  exit 0
fi
printf '%s\\n' "$*" >> '${log}'
printf '%s' '${answer}'
exit 0
`);
    await withBinary(bin, async () => {
      for (const [index, entry] of HANDLER_VALID.entries()) {
        const ctx = readingContext(PROJECT, new Map(), dir);
        const { result, output } = await runView(
          ctx,
          entry.input,
          `ses_view_ok_${index}`,
          `call_view_ok_${index}`,
        );
        const command = `${bin} ${dir} ${entry.flags.join(" ")}`;
        expect(output.action).toBe(entry.action);
        expect(output.verb).toBe(entry.verb);
        expect(output.status).toBe("ok");
        expect(output.bytes).toBe(byteLength(answer));
        expect(output.truncated).toBeUndefined();
        expect(output.answer).toBe(answer);
        expect(output.commands).toEqual([command]);
        expect(output.summary).toContain(`ripwire ${entry.action} ${entry.verb} (ok)`);
        expect(output.summary).toContain(`bytes=${byteLength(answer)}`);
        expect(result.content).toBe(`${output.summary}\n\n${answer}`);
        const lines = (await Bun.file(log).text()).trim().split("\n");
        expect(lines).toHaveLength(index + 1);
        expect(lines.at(-1)).toBe(`${dir} ${entry.flags.join(" ")}`);
      }
    });
  });

  test("missing and cross-family verbs refuse naming usage before permission or spawn", async () => {
    const dir = tempDir();
    const log = `${dir}/validation.log`;
    const bin = await makeBin(`#!/bin/sh
printf '%s\\n' "$*" >> '${log}'
exit 1
`);
    await withBinary(bin, async () => {
      const resources: Array<ReadonlyArray<string>> = [];
      const cases: ReadonlyArray<{
        readonly input: Record<string, unknown>;
        readonly action: "review" | "map";
        readonly usage: string;
      }> = [
        { input: { action: "review" }, action: "review", usage: REVIEW_USAGE },
        { input: { action: "map" }, action: "map", usage: MAP_USAGE },
        { input: { action: "review", verb: "mermaid" }, action: "review", usage: REVIEW_USAGE },
        { input: { action: "map", verb: "pr-context" }, action: "map", usage: MAP_USAGE },
      ];
      for (const [index, entry] of cases.entries()) {
        const ctx = readingContext(PROJECT, new Map(), dir, { directory: dir, resources });
        const { result, output } = await runView(
          ctx,
          entry.input,
          "ses_view_invalid_verb",
          `call_view_invalid_verb_${index}`,
        );
        expect(output.action).toBe(entry.action);
        expect(output.verb).toBeUndefined();
        expect(output.status).toBe("refused");
        expect(output.bytes).toBe(0);
        expect(output.answer).toBe("");
        expect(output.commands).toEqual([]);
        expect(output.summary).toContain(entry.usage);
        expect(result.content).toBe(output.summary);
      }
      expect(resources).toEqual([]);
      expect(await Bun.file(log).exists()).toBe(false);
    });
  });

  test("irrelevant fields and bad values refuse naming usage without spawning", async () => {
    const dir = tempDir();
    const log = `${dir}/field-validation.log`;
    const bin = await makeBin(`#!/bin/sh
printf '%s\\n' "$*" >> '${log}'
exit 1
`);
    const cases: Array<{
      readonly action: "review" | "map";
      readonly verb: string;
      readonly input: Record<string, unknown>;
      readonly usage: string;
    }> = [];
    const add = (action: "review" | "map", verb: string, input: Record<string, unknown>) => {
      cases.push({
        action,
        verb,
        input: { action, verb, ...input },
        usage: action === "review" ? REVIEW_USAGE : MAP_USAGE,
      });
    };

    add("review", "pr-context", { refs: ["main"] });
    add("review", "pr-context", { lanes: 2, task: "x" });
    add("review", "pr-context", { symbol: "apply" });
    add("review", "pr-context", { depth: 1 });
    add("review", "pr-context", { paths: ["a.ts"] });
    add("review", "pr-context", { range: "main..HEAD" });
    add("review", "pr-context", { partition: 2 });
    add("review", "merge-scout", { base: "HEAD~1" });
    add("review", "merge-scout", { lanes: 2, task: "x" });
    add("review", "plan-lanes", { base: "HEAD~1", lanes: 2, task: "x" });
    add("review", "plan-lanes", { refs: ["main"], lanes: 2, task: "x" });
    add("review", "plan-lanes", { symbol: "apply", lanes: 2, task: "x" });
    add("review", "plan-lanes", { depth: 1, lanes: 2, task: "x" });
    add("review", "plan-lanes", { lanes: 2 });
    add("review", "plan-lanes", { task: "x" });
    add("review", "merge-scout", {});
    add("map", "report", { base: "HEAD~1" });
    add("map", "report", { paths: ["a.ts"] });
    add("map", "report", { range: "main..HEAD" });
    add("map", "report", { partition: 2 });
    add("map", "report", { task: "x" });
    add("map", "mermaid", { refs: ["main"] });
    add("map", "communities", { lanes: 2, task: "x" });
    add("map", "zoom", { symbol: "apply" });
    add("map", "owners", { depth: 1 });
    add("map", "tree", { base: "HEAD~1" });

    for (const base of ["", "   ", "main HEAD", "a,b", "main..HEAD", "-x"]) {
      add("review", "pr-context", { base });
    }
    for (const refs of [[], [""], ["main", "a b"], ["a,b"], ["main..HEAD"], ["-x"]]) {
      add("review", "merge-scout", { refs });
    }
    for (const lanes of [1, 17, 2.5, 0, -1]) {
      add("review", "plan-lanes", { lanes, task: "x" });
    }
    for (const task of ["", "   "]) {
      add("review", "plan-lanes", { lanes: 2, task });
    }
    for (const depth of [0, -1, 1.5]) {
      add("map", "zoom", { depth });
    }
    for (const symbol of ["", "   ", "apply\nnow", "apply\rnow"]) {
      add("map", "owners", { symbol });
    }

    await withBinary(bin, async () => {
      const resources: Array<ReadonlyArray<string>> = [];
      for (const [index, entry] of cases.entries()) {
        const ctx = readingContext(PROJECT, new Map(), dir, { directory: dir, resources });
        const { result, output } = await runView(
          ctx,
          entry.input,
          `ses_view_invalid_field_${index}`,
          `call_view_invalid_field_${index}`,
        );
        expect(output.action).toBe(entry.action);
        expect(output.verb).toBe(entry.verb);
        expect(output.status).toBe("refused");
        expect(output.bytes).toBe(0);
        expect(output.answer).toBe("");
        expect(output.commands).toEqual([]);
        expect(output.summary).toContain(entry.usage);
        expect(result.content).toBe(output.summary);
      }
      expect(resources).toEqual([]);
      expect(await Bun.file(log).exists()).toBe(false);
    });
  });

  test("an absent or stale binary answers absent naming install or --doctor without spawning a verb", async () => {
    const dir = tempDir();
    const missing = `${dir}/missing-ripwire`;
    await withBinary(missing, async () => {
      const ctx = readingContext(PROJECT, new Map(), dir);
      const { output } = await runView(
        ctx,
        { action: "review", verb: "pr-context" },
        "ses_view_absent",
        "call_view_absent",
      );
      expect(output).toMatchObject({
        action: "review",
        verb: "pr-context",
        status: "absent",
        bytes: 0,
        answer: "",
        commands: [],
      });
      expect(output.summary).toContain("Install it:");
      expect(output.summary).toContain("redhat-et/ripwire");
    });

    const log = `${dir}/stale.log`;
    const stale = await makeBin(`#!/bin/sh
if [ "$1" = "--version" ]; then
  echo "ripwire 0.7.1 (Release, built_from=test)"
  exit 0
fi
printf '%s\\n' "$*" >> '${log}'
exit 1
`);
    await withBinary(stale, async () => {
      const ctx = readingContext(PROJECT, new Map(), dir);
      const { output } = await runView(
        ctx,
        { action: "map", verb: "mermaid" },
        "ses_view_stale",
        "call_view_stale",
      );
      expect(output).toMatchObject({
        action: "map",
        verb: "mermaid",
        status: "absent",
        bytes: 0,
        answer: "",
        commands: [],
      });
      expect(output.summary).toContain("older than 0.7.2");
      expect(output.summary).toContain("Run ripwire --doctor.");
    });
    expect(await Bun.file(log).exists()).toBe(false);
  });

  test("an answer over 32000 bytes is partial with truncated true and the kept byte length", async () => {
    const dir = tempDir();
    const big = "x".repeat(33_000);
    const answerFile = `${dir}/big.txt`;
    await Bun.write(answerFile, big);
    const bin = await makeBin(`#!/bin/sh
if [ "$1" = "--version" ]; then
  echo "ripwire 0.7.2 (Release, built_from=test)"
  exit 0
fi
cat '${answerFile}'
exit 0
`);
    await withBinary(bin, async () => {
      const ctx = readingContext(PROJECT, new Map(), dir);
      const { result, output } = await runView(
        ctx,
        { action: "map", verb: "zoom", depth: 1 },
        "ses_view_truncated",
        "call_view_truncated",
      );
      const command = `${bin} ${dir} --zoom=1`;
      expect(output.action).toBe("map");
      expect(output.verb).toBe("zoom");
      expect(output.status).toBe("partial");
      expect(output.truncated).toBe(true);
      expect(output.bytes).toBe(32_000);
      expect(output.answer).toBe(big.slice(0, 32_000));
      expect(byteLength(output.answer ?? "")).toBe(32_000);
      expect(output.commands).toEqual([command]);
      expect(output.summary).toContain("ripwire map zoom (partial)");
      expect(output.summary).toContain("bytes=32000");
      expect(output.summary).toContain("truncated from 33000");
      expect(result.content).toBe(`${output.summary}\n\n${output.answer}`);
    });
  });

  test("a nonzero exit is refused with stderr in the summary, empty answer, and the command kept", async () => {
    const dir = tempDir();
    const log = `${dir}/exit-one.log`;
    const bin = await makeBin(`#!/bin/sh
if [ "$1" = "--version" ]; then
  echo "ripwire 0.7.2 (Release, built_from=test)"
  exit 0
fi
printf '%s\\n' "$*" >> '${log}'
echo "view failed" >&2
exit 1
`);
    await withBinary(bin, async () => {
      const ctx = readingContext(PROJECT, new Map(), dir);
      const { result, output } = await runView(
        ctx,
        { action: "map", verb: "owners", symbol: "apply" },
        "ses_view_exit_one",
        "call_view_exit_one",
      );
      expect(output).toMatchObject({
        action: "map",
        verb: "owners",
        status: "refused",
        bytes: 0,
        answer: "",
        commands: [`${bin} ${dir} --owners=apply`],
      });
      expect(output.summary).toContain("ripwire map owners (refused)");
      expect(output.summary).toContain("view failed");
      expect(result.content).toBe(output.summary);
    });
  });

  test("a successful view records legend hashes and appends --legend-seen on the next call", async () => {
    const dir = tempDir();
    const prevTmp = Bun.env.TMPDIR;
    Bun.env.TMPDIR = dir;
    try {
      const log = `${dir}/legend.log`;
      const bin = await makeBin(`#!/bin/sh
if [ "$1" = "--version" ]; then
  echo "ripwire 0.7.2 (Release, built_from=test)"
  exit 0
fi
if [ "$1" = "--legend-dict=seen" ]; then
  cat >/dev/null
  printf '0011223344556677\\n'
  exit 0
fi
printf '%s\\n' "$*" >> '${log}'
printf '%s' '<!-- legend --><report/>'
exit 0
`);
      await withBinary(bin, async () => {
        const ctx = readingContext(PROJECT, new Map(), dir);
        const session = "ses_view_legend";
        const first = await runView(
          ctx,
          { action: "map", verb: "report" },
          session,
          "call_view_legend_1",
        );
        expect(first.output.status).toBe("ok");
        expect(first.output.commands).toEqual([`${bin} ${dir} --report`]);
        const seen = legendSeenFile(ctx, session);
        expect(seen).toBe(`${dir}/spectre-ripwire-seen/${session}.txt`);

        const second = await runView(
          ctx,
          { action: "map", verb: "report" },
          session,
          "call_view_legend_2",
        );
        expect(second.output.commands).toEqual([`${bin} ${dir} --report --legend-seen=${seen}`]);
        const lines = (await Bun.file(log).text()).trim().split("\n");
        expect(lines).toEqual([`${dir} --report`, `${dir} --report --legend-seen=${seen}`]);
        clearLegendSeen(ctx, session);
      });
    } finally {
      if (prevTmp === undefined) delete Bun.env.TMPDIR;
      else Bun.env.TMPDIR = prevTmp;
    }
  });

  test("review and map write no usage row, no memory, and no storage key", async () => {
    const dir = tempDir();
    const bin = await makeBin(`#!/bin/sh
if [ "$1" = "--version" ]; then
  echo "ripwire 0.7.2 (Release, built_from=test)"
  exit 0
fi
printf '%s' '<ok/>'
exit 0
`);
    await withBinary(bin, async () => {
      const values = new Map<string, Schema.Json>();
      const ctx = readingContext(PROJECT, values, dir);
      const inputs: ReadonlyArray<Record<string, unknown>> = [
        { action: "review", verb: "pr-context", base: "HEAD~1" },
        { action: "map", verb: "mermaid" },
      ];
      for (const [index, input] of inputs.entries()) {
        const session = `ses_view_readonly_${index}`;
        const { output } = await runView(ctx, input, session, `call_view_readonly_${index}`);
        expect(output.status).toBe("ok");
        expect(memoriesOf(ctx).has(Session.ID.make(session))).toBe(false);
        expect(await Effect.runPromise(recordsOf(makeStorage(values), PROJECT))).toEqual([]);
        expect(values.size).toBe(0);
      }
      expect(memoriesOf(ctx).size).toBe(0);
    });
  });
});
