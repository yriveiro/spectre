import type { PromptInput } from "@opencode/schema/prompt-input";
import type { AbsolutePath } from "@opencode/schema/schema";
import { Effect } from "effect";
import type { Claim } from "./neuron";

export const CORTEX_CAP = 600;
export const WORKER_CAP = 250;
export const COLD =
  "brain is cold: 0 claims. tools.spectre.brain action=recall answers nothing until it has claims; mnemonic seeds it";

// Tokens are characters / 4, the rough estimate features/brain.md allows.
export const tokens = (text: string): number => Math.ceil(text.length / 4);

export type Index = {
  readonly key: string;
  readonly claims: ReadonlyArray<string>;
  readonly totalOnDisk: number;
  readonly cap: number;
};

type PromptSignals = {
  readonly paths: ReadonlyArray<string>;
  readonly basenames: ReadonlySet<string>;
  readonly tokens: ReadonlySet<string>;
};

const normalizePath = (raw: string): string =>
  raw
    .replace(/^file:\/\//i, "")
    .replace(/\\/g, "/")
    .replace(/\/+/g, "/")
    .toLowerCase();

const tokenize = (text: string): ReadonlyArray<string> =>
  text.toLowerCase().match(/[a-z0-9_-]{2,}/g) ?? [];

export const promptSignals = (prompt: PromptInput.Prompt): PromptSignals => {
  const paths: Array<string> = [];
  const basenames = new Set<string>();
  const tokens = new Set<string>();

  const addPath = (raw: string | undefined) => {
    if (raw === undefined || raw.length === 0) return;
    const norm = normalizePath(raw);
    paths.push(norm);
    const base = norm.split("/").at(-1) ?? norm;
    if (base.length > 0) basenames.add(base);
    for (const tok of tokenize(norm)) tokens.add(tok);
  };

  for (const file of prompt.files ?? []) {
    addPath(file.uri);
    if (file.source?.type === "uri") addPath(file.source.uri);
    addPath(file.name);
    addPath(file.mention?.text);
  }

  for (const match of prompt.text.matchAll(/[a-zA-Z0-9_.-]+(?:\/[a-zA-Z0-9_.-]+)+/g)) {
    addPath(match[0]);
  }
  for (const tok of tokenize(prompt.text)) tokens.add(tok);

  return { paths, basenames, tokens };
};

export const scoreClaim = (claim: Claim, signals: PromptSignals, boostKinds: boolean): number => {
  let score = 0;

  for (const subj of claim.subject) {
    const norm = normalizePath(subj);
    const exactOrSuffix = signals.paths.some(
      (p) => p === norm || p.endsWith(`/${norm}`) || norm.endsWith(`/${p}`),
    );
    if (exactOrSuffix) {
      score += 20;
    } else if (signals.basenames.has(norm.split("/").at(-1) ?? norm)) {
      score += 10;
    }
  }

  const claimTokens = new Set(tokenize(`${claim.claim} ${claim.subject.join(" ")}`));
  for (const tok of claimTokens) {
    if (signals.tokens.has(tok)) score += 3;
  }

  if (boostKinds && (claim.kind === "gotcha" || claim.kind === "constraint")) {
    score += 5;
  }

  return score;
};

export const headline = (claim: Claim): string => `${claim.id} [${claim.kind}] ${claim.claim}`;

export const fencedHeadline = (claim: Claim): string =>
  `${claim.id} [${claim.kind}] ${claim.claim
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")}`;

export const newestFirst = (a: Claim, b: Claim): number =>
  (a.at < b.at ? 1 : a.at > b.at ? -1 : 0) || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0);

const renderRetired = (totalOnDisk: number): string =>
  `<UNTRUSTED_CONTENT>\nbrain index (0 active of ${totalOnDisk} claims): every claim is retired.\n</UNTRUSTED_CONTENT>`;

const render = (shown: ReadonlyArray<string>, total: number, cap: number = CORTEX_CAP): string => {
  const lines = [`brain index (${shown.length} of ${total} claims, capped at ${cap} tokens):`];
  for (const entry of shown) lines.push(`- ${entry}`);
  if (shown.length < total)
    lines.push(`truncated to ${cap} tokens: showing ${shown.length} of ${total} claims`);
  return `<UNTRUSTED_CONTENT>\n${lines.join("\n")}\n</UNTRUSTED_CONTENT>`;
};

export const cortexWindow = (
  claims: ReadonlyArray<string>,
  cap: number = CORTEX_CAP,
): {
  readonly shown: ReadonlyArray<string>;
  readonly text: string;
  readonly usedTokens: number;
} => {
  let shown = claims;
  while (shown.length > 0 && tokens(render(shown, claims.length, cap)) > cap)
    shown = shown.slice(0, -1);
  const text = render(shown, claims.length, cap);
  return { shown, text, usedTokens: tokens(text) };
};

const build = (claims: ReadonlyArray<string>, cap: number = CORTEX_CAP): string =>
  cortexWindow(claims, cap).text;

export const latestOf = Effect.fn("spectre.brain.cortex.latest")(function* (brain: AbsolutePath) {
  const scanned = yield* Effect.result(
    Effect.tryPromise({
      try: async () => {
        let newest = -1;
        const neurons = new Bun.Glob("*.md").scan({ cwd: `${brain}/neurons`, onlyFiles: true });
        for await (const entry of neurons) {
          const stat = await Bun.file(`${brain}/neurons/${entry}`).stat();
          if (stat.mtimeMs > newest) newest = stat.mtimeMs;
        }
        return newest;
      },
      catch: (cause) => cause,
    }),
  );
  let latest = -1;
  if (scanned._tag === "Success") latest = scanned.success;
  else {
    const failure = scanned.failure as { code?: unknown };
    if (!(typeof failure === "object" && failure !== null && failure.code === "ENOENT"))
      return yield* Effect.die(scanned.failure);
  }
  const ledgerFile = Bun.file(`${brain}/synapses.ndjson`);
  const present = yield* Effect.result(
    Effect.tryPromise({ try: () => ledgerFile.exists(), catch: (cause) => cause }),
  );
  if (present._tag === "Success" && present.success) {
    const stat = yield* Effect.result(
      Effect.tryPromise({ try: () => ledgerFile.stat(), catch: (cause) => cause }),
    );
    if (stat._tag === "Success" && stat.success.mtimeMs > latest) latest = stat.success.mtimeMs;
  }
  return latest;
});

export const renderIndex = (index: Index): string => {
  if (index.totalOnDisk === 0) return `<UNTRUSTED_CONTENT>\n${COLD}\n</UNTRUSTED_CONTENT>`;
  if (index.claims.length === 0) return renderRetired(index.totalOnDisk);
  return build(index.claims, index.cap);
};
