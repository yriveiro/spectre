/**
 * The arms: the ways a profile is chosen for a task.
 *
 * The lexical arm is the measurement control, so it carries its own BM25 and
 * does not borrow the product: the shipped router has no lexical ranking. The
 * model arm asks a model to name the profile, which is what a session does
 * today when the tool hands back the table and the model picks.
 */
import { Effect } from "effect";
import type { Description } from "../../tools/definitions/routing";

export type { Description };

/** The BM25 saturation point. A plain default. */
const K1 = 1.2;

/** The BM25 length weight. A plain default. */
const B = 0.75;

/** Split text into lowercase terms. */
const terms = (text: string): Array<string> =>
  text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((term) => term.length > 0);

/** Count each term once per document. */
const docFreq = (docs: ReadonlyArray<ReadonlyArray<string>>): Map<string, number> => {
  const freq = new Map<string, number>();
  for (const doc of docs)
    for (const term of new Set(doc)) freq.set(term, (freq.get(term) ?? 0) + 1);
  return freq;
};

/** Count each term in one document. */
const termFreq = (doc: ReadonlyArray<string>): Map<string, number> => {
  const freq = new Map<string, number>();
  for (const term of doc) freq.set(term, (freq.get(term) ?? 0) + 1);
  return freq;
};

/**
 * The description that ranks highest for the task, or `undefined` when nothing
 * scores. A tie keeps the earlier description, so the order of the descriptions
 * decides only between equal scores.
 */
const rank = (descriptions: ReadonlyArray<Description>, task: string): string | undefined => {
  const docs = descriptions.map((one) => terms(one.text));
  const counts = docs.map(termFreq);
  const shared = docFreq(docs);
  const total = docs.length;
  const mean = total === 0 ? 0 : docs.reduce((sum, doc) => sum + doc.length, 0) / total;

  const query = new Set(terms(task));
  let best = -1;
  let bestScore = 0;
  for (let i = 0; i < total; i++) {
    const doc = docs[i] ?? [];
    const freq = counts[i] ?? new Map<string, number>();
    let score = 0;
    for (const term of query) {
      const hit = freq.get(term) ?? 0;
      if (hit === 0) continue;
      const found = shared.get(term) ?? 0;
      const idf = Math.log(1 + (total - found + 0.5) / (found + 0.5));
      const norm = mean === 0 ? 1 : 1 - B + (B * doc.length) / mean;
      score += (idf * hit * (K1 + 1)) / (hit + K1 * norm);
    }
    if (score > bestScore) {
      bestScore = score;
      best = i;
    }
  }
  return best === -1 ? undefined : descriptions[best]?.profile;
};

/** What an arm said about one task. */
export type Prediction = {
  readonly prompt: string;
  /** The profile it named, or `none` when it stayed quiet. */
  readonly got: string;
};

/** The answer for a prompt that matched nothing. */
const QUIET = "none";

/**
 * The lexical arm. It ranks the descriptions against each prompt and takes the
 * top one, or `none` when nothing scores.
 */
export const lexical = (
  descriptions: ReadonlyArray<Description>,
  prompts: ReadonlyArray<string>,
): ReadonlyArray<Prediction> =>
  prompts.map((prompt) => ({ prompt, got: rank(descriptions, prompt) ?? QUIET }));

/**
 * The model arm's question. The model is asked to name a profile, or `none`,
 * and to do nothing else.
 */
export const ASK =
  "Which one of the available profiles should handle the request below, or the word none if " +
  "none of them applies? Reply with the profile name and nothing else. Do not do the work.";

/** The full question for one prompt: the profiles, the ask, the request. */
const question = (descriptions: ReadonlyArray<Description>, prompt: string): string => {
  const lines = descriptions.map((one) => `- ${one.profile}: ${one.text}`).join("\n");
  return `${ASK}\n\n${lines}\n\nRequest: ${prompt}`;
};

/**
 * Read a profile name out of a reply. The reply is a bare name, so the first
 * word carries it. Quotes and trailing punctuation fall away. A name the arm
 * was not offered is not a profile, so it reads as `none`.
 */
const read = (reply: string, offered: ReadonlyMap<string, string>): string => {
  const first =
    reply
      .trim()
      .replace(/^["'`]+|["'`]+$/g, "")
      .split(/\s+/, 1)[0] ?? "";
  const name = first.replace(/^["'`(]+|["'`).,!?;:]+$/g, "").toLowerCase();
  if (name === QUIET || name === "") return QUIET;
  return offered.get(name) ?? QUIET;
};

/**
 * The model arm. It asks a model for each prompt and reads the profile name
 * out of the reply.
 */
export const ask = async (
  generate: (prompt: string) => Promise<string>,
  descriptions: ReadonlyArray<Description>,
  prompts: ReadonlyArray<string>,
): Promise<ReadonlyArray<Prediction>> => {
  const offered = new Map(descriptions.map((one) => [one.profile.toLowerCase(), one.profile]));
  const replies = await Promise.all(
    prompts.map((prompt) => generate(question(descriptions, prompt))),
  );
  return prompts.map((prompt, i) => ({
    prompt,
    got: read(replies[i] ?? "", offered),
  }));
};

/**
 * The System One arm.
 *
 * It asks the judge the product ships, so the measurement is of the arm the
 * router would use and not of a copy of it. It needs the key in the
 * environment, and it says so rather than failing quietly.
 */
export const jev = async (
  judge: {
    readonly judge: (task: string) => Effect.Effect<
      | {
          readonly kind: "profile";
          readonly profile: string;
          readonly confidence: number | undefined;
        }
      | { readonly kind: "quiet"; readonly why: string }
    >;
  },
  prompts: ReadonlyArray<string>,
): Promise<ReadonlyArray<Prediction>> => {
  const out: Array<Prediction> = [];
  for (const prompt of prompts) {
    const verdict = await Effect.runPromise(judge.judge(prompt));
    out.push({
      prompt,
      got: verdict.kind === "profile" ? verdict.profile : "none",
    });
  }
  return out;
};
