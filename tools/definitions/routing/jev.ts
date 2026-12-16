import { Model, type Plugin } from "@opencode/plugin/effect";
import { Effect } from "effect";
import type { Judge, Verdict } from "./judge";

export type Decide = Plugin.Context["experimental"]["generate"]["decisions"];

type Decision = Effect.Success<ReturnType<Decide>>;
type Answer = Decision["answers"][number];

/** The budget the arm waits, when the config sets none. A delegation runs on every task, so the wait stays short. */
export const DEFAULT_TIMEOUT_MS = 2000;

export const QUESTION_ID = "profile";

/** The label of the way out of the question, and what it says. */
export const NONE_LABEL = "none";

/**
 * The criterion that lets the judge stay quiet.
 *
 * It names the requests that are not work of any kind, because a request that
 * fits no profile is not a request a profile should be chosen for.
 */
export const NONE_CRITERION =
  "the request is not work of any kind: a greeting, a repetition, a translation, a question about the session, or an answer to a yes-or-no question";

/** The instructions the question carries. */
export const QUESTION_INSTRUCTIONS =
  "One task statement follows. Name the profile the task belongs to. Answer with one profile name.";

/** The instructions the session LLM prompt carries. */
export const SESSION_INSTRUCTIONS =
  "Choose exactly one profile for the task below. Answer with only one profile name from the list, or answer exactly none when no profile fits the task.";

export type JevSettings = {
  readonly model?: string | undefined;
  /** The budget in milliseconds. */
  readonly timeout?: number | undefined;
};

export const judgeRef = (model: string): string => {
  if (typeof model !== "string" || model.trim() === "")
    throw new Error("judgeRef requires an explicit judge model string");
  return model.includes("/") ? model : `opencode/${model}`;
};

type Quiet = Extract<Verdict, { readonly kind: "quiet" }>;

const quiet = (why: string): Quiet => ({ kind: "quiet", why });

const failed = (why: string): Quiet => ({ kind: "quiet", why, failure: true });

type Ref =
  | { readonly kind: "parsed"; readonly model: Model.Ref; readonly text: string }
  | { readonly kind: "refused"; readonly why: string };

const parseRef = (text: string): Ref => {
  try {
    return { kind: "parsed", model: Model.Ref.parse(text), text };
  } catch (error) {
    return {
      kind: "refused",
      why: `The judge model "${text}" is not a model ref: ${textOf(error)}`,
    };
  }
};

const textOf = (error: unknown): string =>
  typeof error === "object" &&
  error !== null &&
  "message" in error &&
  typeof error.message === "string"
    ? error.message
    : String(error);

const criteriaOf = (
  profiles: Readonly<Record<string, string | undefined>>,
): Record<string, string> => {
  const criteria: Record<string, string> = {};
  for (const [name, match] of Object.entries(profiles)) {
    if (match !== undefined && match !== "") criteria[name] = match;
  }
  return criteria;
};

const ranked = (
  probabilities: ReadonlyArray<{ readonly value: string | boolean; readonly probability: number }>,
  criteria: Readonly<Record<string, string>>,
): ReadonlyArray<{ readonly profile: string; readonly probability: number }> =>
  probabilities
    .flatMap((one) =>
      typeof one.value === "string" && one.value in criteria && one.probability > 0
        ? [{ profile: one.value, probability: one.probability }]
        : [],
    )
    .toSorted((one, two) => two.probability - one.probability);

const read = (answer: Answer | undefined, criteria: Readonly<Record<string, string>>): Verdict => {
  if (answer === undefined) return failed(`The host returned no answer for "${QUESTION_ID}".`);
  if (answer.type === "error") return failed(`The judge gave no answer: ${answer.reason}.`);
  if (answer.type !== "choice")
    return failed("The answer is not a choice answer, so the arm cannot read it.");
  const choice = answer.choice;
  if (typeof choice !== "string") return failed("The answer is not a profile name.");
  if (choice === NONE_LABEL) return quiet("The judge says no profile fits this task.");
  if (!(choice in criteria))
    return quiet(`The answer names "${choice}", and the config has no profile with that name.`);
  return {
    kind: "profile",
    profile: choice,
    confidence: answer.probabilities.find((one) => one.value === choice)?.probability,
    alternatives: ranked(answer.probabilities, criteria),
  };
};

const boundedJudge = (
  budget: number,
  work: (task: string) => Effect.Effect<Verdict, unknown>,
  onFailure: (cause: unknown) => Verdict,
): Judge => ({
  judge: (task) =>
    Effect.gen(function* () {
      const outcome = yield* Effect.result(
        work(task).pipe(
          Effect.timeoutOrElse({
            duration: budget,
            orElse: () => Effect.succeed(failed(`The judge made no answer within ${budget} ms.`)),
          }),
        ),
      );
      return outcome._tag === "Failure" ? onFailure(outcome.failure) : outcome.success;
    }),
});

export const jevJudge = (
  settings: JevSettings,
  profiles: Readonly<Record<string, string | undefined>>,
  decide: Decide,
): Judge => {
  const budget = settings.timeout ?? DEFAULT_TIMEOUT_MS;
  const criteria = criteriaOf(profiles);
  if (Object.keys(criteria).length > 0) criteria[NONE_LABEL] = NONE_CRITERION;

  const model =
    settings.model === undefined || settings.model === ""
      ? failed("The judge config names no model, so the decision transport was not asked.")
      : Object.keys(criteria).length === 0
        ? failed('The profiles carry no "match" text, so the question has no choices.')
        : parseRef(judgeRef(settings.model));
  if (model.kind === "quiet") return { judge: () => Effect.succeed(model) };
  if (model.kind === "refused") return { judge: () => Effect.succeed(failed(model.why)) };

  return boundedJudge(
    budget,
    (task) =>
      decide({
        model: model.model,
        input: [{ type: "text", text: task }],
        questions: [
          {
            type: "choice",
            name: QUESTION_ID,
            instructions: QUESTION_INSTRUCTIONS,
            choices: Object.entries(criteria).map(([value, description]) => ({
              value,
              description,
            })),
          },
        ],
      }).pipe(
        Effect.map((decision) =>
          read(
            decision.answers.find((one) => one.name === QUESTION_ID),
            criteria,
          ),
        ),
      ),
    (cause) => failed(`The host could not ask ${model.text}: ${textOf(cause)}`),
  );
};

export type SessionGenerate = (prompt: string) => Effect.Effect<{ readonly text: string }, unknown>;

export const sessionPrompt = (
  task: string,
  profiles: Readonly<Record<string, string | undefined>>,
): string => {
  const choices = Object.entries(criteriaOf(profiles))
    .map(([name, match]) => `- ${name}: ${match}`)
    .join("\n");
  return `${SESSION_INSTRUCTIONS}\n\nProfiles:\n${choices}\n\nTask:\n${task}`;
};

export const readSessionAnswer = (
  text: string,
  profiles: Readonly<Record<string, string | undefined>>,
): Verdict => {
  const criteria = criteriaOf(profiles);
  const answer = text.trim();
  if (answer === "") return failed("The session LLM returned an empty answer.");
  if (/\s/.test(answer))
    return failed(`The session LLM answer "${answer}" is not one profile name.`);
  if (answer === NONE_LABEL) return quiet("The judge says no profile fits this task.");
  if (answer in criteria) return { kind: "profile", profile: answer, confidence: undefined };
  if (/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(answer))
    return quiet(`The answer names "${answer}", and the config has no profile with that name.`);
  return failed(`The session LLM answer "${answer}" is not one profile name.`);
};

export const sessionJudge = (
  settings: JevSettings,
  profiles: Readonly<Record<string, string | undefined>>,
  generate: SessionGenerate,
): Judge => {
  const budget = settings.timeout ?? DEFAULT_TIMEOUT_MS;
  const criteria = criteriaOf(profiles);

  return boundedJudge(
    budget,
    (task) =>
      Object.keys(criteria).length === 0
        ? Effect.succeed(failed('The profiles carry no "match" text, so the judge has no choices.'))
        : generate(sessionPrompt(task, criteria)).pipe(
            Effect.map((out) => readSessionAnswer(out.text, criteria)),
          ),
    (cause) => failed(`The session LLM could not answer: ${textOf(cause)}`),
  );
};
