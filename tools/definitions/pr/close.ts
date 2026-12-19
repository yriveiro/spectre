import { Effect } from "effect";
import { lintProse } from "../prose";
import { answered, apiGet, parseJson, recordOf } from "./api";
import type { Close, Output } from "./fields";
import { prClose, pullRequestForClose } from "./read";

export type Acknowledgement = {
  readonly missing: ReadonlyArray<string>;
  readonly stray: ReadonlyArray<string>;
};

export const commitAcknowledgement = (
  commits: ReadonlyArray<string>,
  given: ReadonlyArray<string> | undefined,
): Acknowledgement => {
  const entries = (given ?? []).map((one) => one.trim().toLowerCase()).filter((one) => one !== "");
  const usable = entries.filter((one) => one.length >= 7);
  const short = entries.filter((one) => one.length < 7);
  const lowered = commits.map((one) => one.toLowerCase());
  const missing = commits.filter(
    (_one, index) => !usable.some((entry) => lowered[index]?.startsWith(entry)),
  );
  const stray = [
    ...short,
    ...usable.filter((entry) => !lowered.some((oid) => oid.startsWith(entry))),
  ];
  return { missing, stray };
};

const PREFIX = "acknowledgedCommits";

export const closePullRequest = Effect.fn("spectre.pr.close")(function* (
  cwd: string,
  input: Close,
) {
  const failed = (problems: string, draft = false) =>
    ({
      status: "failed",
      problems,
      pushed: false,
      draft,
      directory: cwd,
    }) satisfies Output;

  const reason = input.supersedeReason.trim();
  if (reason === "")
    return failed(
      `supersedeReason is empty, so PR #${input.number} cannot be closed as superseded. State why it is superseded instead of merged. Nothing was closed.`,
    );

  const prose = lintProse(reason)
    .filter((one) => one.level === "hard")
    .map((one) => `prose-${one.rule}: \`supersedeReason\` (${one.text}): ${one.why}`);
  if (prose.length > 0) return failed(prose.join("\n"));

  const readBack = yield* pullRequestForClose(cwd, input.number);
  if (!readBack.ok) return failed(readBack.problems);
  const { facts } = readBack;

  if (facts.state === "MERGED")
    return failed(
      `PR #${facts.number} is already merged, so there is nothing to close. Nothing was closed.`,
      facts.isDraft,
    );
  if (facts.state !== "OPEN")
    return failed(
      `PR #${facts.number} is already closed without merging, so there is nothing to close. Nothing was closed.`,
      facts.isDraft,
    );

  const { missing, stray } = commitAcknowledgement(facts.commits, input.acknowledgedCommits);
  if (missing.length > 0 || stray.length > 0) {
    const lines = [
      `PR #${facts.number} is open on ${facts.headRefName}, so closing it abandons its head commits.`,
    ];
    if (missing.length > 0)
      lines.push(
        `acknowledgedCommits does not name these head commits: ${missing.join(", ")}. Name every head commit by full or short SHA.`,
      );
    if (stray.length > 0)
      lines.push(
        `${PREFIX} entries match no head commit: ${stray.join(", ")}. Remove entries that name no head commit.`,
      );
    lines.push("Nothing was closed.");
    return failed(lines.join("\n"), facts.isDraft);
  }

  const closed = yield* prClose(cwd, facts.number, reason);
  if (!closed.ok) return failed(closed.problems, facts.isDraft);

  const stack = yield* apiGet(cwd, `repos/{owner}/{repo}/pulls/${facts.number}`);
  const stackRow = answered(stack) ? recordOf(recordOf(parseJson(stack.out))?.stack) : undefined;
  const stackNumber = stackRow?.number;
  const stackPosition = stackRow?.position;
  const warning =
    typeof stackNumber === "number" && typeof stackPosition === "number"
      ? `this PR was in stack #${stackNumber} at position ${stackPosition}. The stack keeps the branch. Relink the survivors with action stack.`
      : undefined;

  return {
    status: "closed",
    number: facts.number,
    url: facts.url,
    headRefName: facts.headRefName,
    title: facts.title,
    ...(warning === undefined ? {} : { problems: warning }),
  } satisfies Output;
});
