import { Cause, Effect } from "effect";
import { degradeOr } from "#tools/result";
import type { Contract, Feature, GoalView } from "./contract";
import { ledgerPath } from "./contract";

const whyOf = (cause: unknown): string => (cause instanceof Error ? cause.message : String(cause));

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

export const ensureHeader = Effect.fn("spectre.goal.ledger.header")(function* (
  goal: GoalView,
  contract: Contract,
  place: Feature,
  sessionID: string,
) {
  return yield* degradeOr(ensureHeaderInner(goal, contract, place, sessionID), (cause) =>
    Effect.succeed({ status: "failed" as const, why: whyOf(Cause.squash(cause)) }),
  );
});

const ensureHeaderInner = Effect.fn("spectre.goal.ledger.header.inner")(function* (
  goal: GoalView,
  contract: Contract,
  place: Feature,
  sessionID: string,
) {
  const path = ledgerPath(place.directory);
  const file = Bun.file(path);
  const write = Effect.fn("spectre.goal.ledger.write")(function* (render: () => string) {
    yield* Effect.tryPromise({
      try: () => Bun.write(path, render()),
      catch: (cause) => cause,
    });
  });
  const existing = yield* Effect.result(
    Effect.tryPromise({ try: () => file.exists(), catch: (cause) => cause }),
  );
  if (existing._tag === "Failure")
    return {
      status: "failed" as const,
      why: whyOf(existing.failure),
    };
  if (existing.success) {
    const text = yield* Effect.result(
      Effect.tryPromise({ try: () => file.text(), catch: (cause) => cause }),
    );
    if (text._tag === "Failure")
      return {
        status: "failed" as const,
        why: whyOf(text.failure),
      };
    const heading = `## Goal ${goal.id}`;
    if (text.success.split("\n").some((line) => line.trim() === heading))
      return { status: "present" as const };
    const tail = text.success.replace(/\s*$/, "");
    const wrote = yield* Effect.result(
      write(
        () => `${tail === "" ? "" : `${tail}\n\n`}${header(goal, contract, place, sessionID)}\n`,
      ),
    );
    if (wrote._tag === "Failure")
      return {
        status: "failed" as const,
        why: whyOf(wrote.failure),
      };
    return { status: "written" as const };
  }
  const created = yield* Effect.result(
    write(() => `${header(goal, contract, place, sessionID)}\n`),
  );
  if (created._tag === "Failure")
    return {
      status: "failed" as const,
      why: whyOf(created.failure),
    };
  return { status: "written" as const };
});
