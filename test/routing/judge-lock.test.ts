import { describe, expect, test } from "bun:test";
import { Effect } from "effect";
import {
  type Decide,
  jevJudge,
  NONE_LABEL,
  QUESTION_ID,
  sessionJudge,
} from "../../tools/definitions/routing/jev";
import type { Judge, Verdict } from "../../tools/definitions/routing/judge";

const TASK = "Rename the setting everywhere, and keep the behaviour unchanged.";
const MATCHES: Readonly<Record<string, string>> = {
  mechanical: "Use when the task changes text and alters no behaviour.",
  search: "Use when the task looks for code, and reads what it finds.",
};

type Decision = Effect.Success<ReturnType<Decide>>;

const decision: Decision = {
  answers: [
    {
      type: "choice",
      name: QUESTION_ID,
      choice: "search",
      probabilities: [
        { value: "mechanical", probability: 0.1 },
        { value: "search", probability: 0.8 },
        { value: NONE_LABEL, probability: 0.1 },
      ],
      confidence: 0.9,
    },
  ],
};

describe("judge transport lock", () => {
  test("a pinned judge resolves the profile through the decisions effect", async () => {
    const decide: Decide = () => Effect.succeed(decision);
    const judge: Judge = jevJudge({ model: "acme/jev-1", timeout: 50 }, MATCHES, decide);
    const verdict: Verdict = await judge.judge(TASK).pipe(Effect.runPromise);
    expect(verdict).toMatchObject({ kind: "profile", profile: "search", confidence: 0.8 });
  });

  test("the session judge resolves the profile through the session generate effect", async () => {
    const prompts: Array<string> = [];
    const judge: Judge = sessionJudge({ timeout: 50 }, MATCHES, (prompt) => {
      prompts.push(prompt);
      return Effect.succeed({ text: "search" });
    });
    const verdict: Verdict = await judge.judge(TASK).pipe(Effect.runPromise);
    expect(prompts).toHaveLength(1);
    expect(verdict).toStrictEqual({
      kind: "profile",
      profile: "search",
      confidence: undefined,
    });
  });
});
