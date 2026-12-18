import type { Agent, Plugin } from "@opencode/plugin/effect";
import { InstructionEntry } from "@opencode/schema/instruction-entry";
import type { Session } from "@opencode/schema/session";
import { Effect } from "effect";
import type { Process } from "#tools/process";
import { isSpectre } from "./agents";
import type { Health } from "./policy";
import { rootOf } from "./root";
import { run } from "./run";
import { markOrientDue } from "./state";

export const ORIENT_KEY = InstructionEntry.Key.make("spectre.orient");
export const ORIENT_TOKEN_BUDGET = 400;
export const ORIENT_TIMEOUT_MS = 5_000;

const ORIENT_ARGV: readonly string[] = [".", "--handoff", `--token-budget=${ORIENT_TOKEN_BUDGET}`];

export interface CompactionEvent {
  readonly sessionID: Session.ID;
  readonly agent: Agent.ID;
}

export const orientOnCompaction = (
  ctx: Plugin.Context,
  event: CompactionEvent,
): Effect.Effect<void> =>
  Effect.sync(() => {
    if (isSpectre(event.agent)) markOrientDue(ctx, event.sessionID);
  });

export const writeOrient = (
  ctx: Plugin.Context,
  sessionID: Session.ID,
  health: Health,
  options?: { readonly timeoutMs?: number },
): Effect.Effect<void, never, Process> =>
  Effect.gen(function* () {
    if (health.kind !== "ready") {
      yield* Effect.logWarning("search orient skipped", { sessionID, status: health.kind });
      return;
    }
    const entry = ctx.session?.instructions?.entry;
    if (entry === undefined) {
      yield* Effect.logWarning("search orient skipped", { sessionID, status: "no-entry" });
      return;
    }
    const root = yield* rootOf(ctx, sessionID);
    const result = yield* run(root, ORIENT_ARGV, {
      timeoutMs: options?.timeoutMs ?? ORIENT_TIMEOUT_MS,
    });
    if (result.status !== "answered" && result.status !== "partial") {
      yield* Effect.logWarning("search orient skipped", {
        sessionID,
        status: result.status,
        note: result.note,
      });
      return;
    }
    const packet = result.answer.trim();
    if (packet === "") {
      yield* Effect.logWarning("search orient skipped", { sessionID, status: "empty" });
      return;
    }
    const outcome = yield* Effect.result(entry.put({ sessionID, key: ORIENT_KEY, value: packet }));
    if (outcome._tag === "Failure") {
      yield* Effect.logWarning("search orient put failed", {
        sessionID,
        cause: outcome.failure,
      });
    }
  });
