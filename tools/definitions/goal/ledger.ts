import { Effect } from "effect";
import type { Contract, Feature, GoalView } from "./contract";
import { ledgerPath } from "./contract";

/**
 * The ledger is prose, and this module owns its header. The model appends one
 * row per round; nothing here parses a row or rewrites an earlier section.
 *
 * The file is the durable half. The host keeps only `Goal.State` (objective,
 * status, rounds, the reviewer's last reason), and a continuation carries one
 * reviewer sentence. After a pause, a restart or a compaction, `.spectre/run.md`
 * is what a later round or a later session reads.
 */

export type HeaderWrite =
  | { readonly status: "written" }
  | { readonly status: "present" }
  | { readonly status: "failed"; readonly why: string };

const header = (goal: GoalView, contract: Contract, place: Feature, sessionID: string): string =>
  [
    `## Goal ${goal.id}`,
    "",
    `- Objective: ${contract.objective}`,
    `- Session: ${sessionID}`,
    `- Worktree: ${place.directory} (branch ${place.branch})`,
    `- Exit: ${contract.predicate}`,
    `- Check: ${contract.check}`,
    ...(contract.evidence === undefined ? [] : [`- Evidence also required: ${contract.evidence}`]),
    `- Armed: ${new Date(goal.updatedAt).toISOString()}`,
    "",
    "| round | changed | check output | predicate moved | head |",
    "| ----- | ------- | ------------ | --------------- | ---- |",
    "",
  ].join("\n");

/**
 * Append the section once. A second `arm` for the same goal — the idempotent
 * path — finds its id already there and writes nothing.
 */
export const ensureHeader = Effect.fn("spectre.goal.ledger.header")(function* (
  goal: GoalView,
  contract: Contract,
  place: Feature,
  sessionID: string,
) {
  const path = ledgerPath(place.directory);
  const file = Bun.file(path);
  const write = Effect.fn("spectre.goal.ledger.write")(function* (content: string) {
    yield* Effect.tryPromise({
      try: () => Bun.write(path, content),
      catch: (cause) => cause,
    });
  });
  const existing = yield* Effect.result(
    Effect.tryPromise({ try: () => file.exists(), catch: (cause) => cause }),
  );
  if (existing._tag === "Failure")
    return {
      status: "failed" as const,
      why: existing.failure instanceof Error ? existing.failure.message : String(existing.failure),
    };
  if (existing.success) {
    const text = yield* Effect.result(
      Effect.tryPromise({ try: () => file.text(), catch: (cause) => cause }),
    );
    if (text._tag === "Failure")
      return {
        status: "failed" as const,
        why: text.failure instanceof Error ? text.failure.message : String(text.failure),
      };
    const heading = `## Goal ${goal.id}`;
    if (text.success.split("\n").some((line) => line.trim() === heading))
      return { status: "present" as const };
    const tail = text.success.replace(/\s*$/, "");
    const wrote = yield* Effect.result(
      write(`${tail === "" ? "" : `${tail}\n\n`}${header(goal, contract, place, sessionID)}\n`),
    );
    if (wrote._tag === "Failure")
      return {
        status: "failed" as const,
        why: wrote.failure instanceof Error ? wrote.failure.message : String(wrote.failure),
      };
    return { status: "written" as const };
  }
  const created = yield* Effect.result(write(`${header(goal, contract, place, sessionID)}\n`));
  if (created._tag === "Failure")
    return {
      status: "failed" as const,
      why: created.failure instanceof Error ? created.failure.message : String(created.failure),
    };
  return { status: "written" as const };
});
