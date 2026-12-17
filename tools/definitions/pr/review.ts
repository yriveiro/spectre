import type { Plugin } from "@opencode/plugin/effect";
import { Session } from "@opencode/schema/session";
import { DateTime, Effect } from "effect";

type BlockedReviewGate<Kind extends "pending" | "failed" | "unavailable"> = {
  readonly kind: Kind;
  readonly sessionIDs: ReadonlyArray<string>;
  readonly problems: string;
};

export type ReviewGate =
  | { readonly kind: "clear" }
  | BlockedReviewGate<"pending">
  | BlockedReviewGate<"failed">
  | BlockedReviewGate<"unavailable">;

type ReviewerState =
  | { readonly kind: "clear" }
  | { readonly kind: "pending"; readonly sessionID: string }
  | { readonly kind: "failed"; readonly sessionID: string }
  | { readonly kind: "unavailable"; readonly sessionID: string };

const timestamp = (value: unknown): number | undefined => {
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (DateTime.isDateTime(value)) return DateTime.toEpochMillis(value);
  if (value instanceof Date) {
    const time = value.getTime();
    return Number.isFinite(time) ? time : undefined;
  }
  if (typeof value !== "object" || value === null || !("epochMillis" in value)) return undefined;
  const time = value.epochMillis;
  return typeof time === "number" && Number.isFinite(time) ? time : undefined;
};

const running = (busy: unknown, idle: unknown): boolean => {
  if (idle === undefined) return true;
  const started = timestamp(busy);
  const ended = timestamp(idle);
  return started !== undefined && ended !== undefined && started > ended;
};

const REVIEWER_ID = /^ses_\S+$/;

export const checkReviewers: (
  ctx: Plugin.Context,
  ownerSessionID: string | undefined,
  reviewers: ReadonlyArray<string> | undefined,
) => Effect.Effect<ReviewGate, never> = Effect.fn("spectre.pr.reviewers")(function* (
  ctx: Plugin.Context,
  ownerSessionID: string | undefined,
  reviewers: ReadonlyArray<string> | undefined,
) {
  let inferred: ReadonlyArray<string> = [];

  if (ownerSessionID !== undefined) {
    if (typeof ctx.session?.list !== "function") {
      return {
        kind: "unavailable",
        sessionIDs: [ownerSessionID],
        problems: `reviewer sessions could not be listed for owner session ${ownerSessionID}. Retry the list, or stop.`,
      };
    }

    const listed = yield* Effect.result(
      ctx.session.list({
        parentID: Session.ID.make(ownerSessionID),
        archived: false,
        order: "desc",
        limit: 100,
      }),
    );
    if (listed._tag === "Failure") {
      return {
        kind: "unavailable",
        sessionIDs: [ownerSessionID],
        problems: `reviewer sessions could not be listed for owner session ${ownerSessionID}. Retry the list, or stop.`,
      };
    }

    if (
      listed.success === undefined ||
      listed.success === null ||
      typeof listed.success !== "object" ||
      !("data" in listed.success) ||
      !Array.isArray(listed.success.data)
    ) {
      return {
        kind: "unavailable",
        sessionIDs: [ownerSessionID],
        problems: `reviewer sessions could not be listed for owner session ${ownerSessionID}. Retry the list, or stop.`,
      };
    }

    if (listed.success.data.length > 0) {
      const direct = [] as Array<string>;
      for (const session of listed.success.data) {
        if (
          typeof session !== "object" ||
          session === null ||
          !("id" in session) ||
          typeof session.id !== "string" ||
          !REVIEWER_ID.test(session.id)
        ) {
          return {
            kind: "unavailable",
            sessionIDs: [ownerSessionID],
            problems: `reviewer sessions could not be identified for owner session ${ownerSessionID}. Retry the list, or stop.`,
          };
        }
        if ("parentID" in session && session.parentID !== ownerSessionID) continue;
        direct.push(session.id);
      }
      inferred = [...new Set(direct)];

      if (reviewers === undefined && inferred.length === 0) {
        return {
          kind: "unavailable",
          sessionIDs: [ownerSessionID],
          problems: `reviewer sessions could not be identified for owner session ${ownerSessionID}. Retry the list, or stop.`,
        };
      }
    }

    if (reviewers === undefined && listed.success.data.length === 0) {
      return { kind: "clear" };
    }
  } else if (reviewers === undefined) {
    return { kind: "clear" };
  }

  const resolvedReviewers =
    reviewers === undefined ? inferred : [...new Set([...reviewers, ...inferred])];

  const states: ReadonlyArray<ReviewerState> = yield* Effect.forEach(
    resolvedReviewers,
    (sessionID) =>
      Effect.gen(function* () {
        const result = yield* Effect.result(
          ctx.session.get({ sessionID: Session.ID.make(sessionID) }),
        );
        if (result._tag === "Failure") return { kind: "unavailable", sessionID } as const;

        const session = result.success;
        if (
          session === undefined ||
          session === null ||
          typeof session !== "object" ||
          !("time" in session) ||
          typeof session.time !== "object" ||
          session.time === null
        ) {
          return { kind: "unavailable", sessionID } as const;
        }
        if (
          ownerSessionID !== undefined &&
          (session.parentID === undefined || session.parentID !== ownerSessionID)
        ) {
          return { kind: "unavailable", sessionID } as const;
        }
        if (session.outcome === "failed" || session.outcome === "interrupted") {
          return { kind: "failed", sessionID } as const;
        }
        if (
          session.outcome !== "succeeded" ||
          session.time.idle === undefined ||
          running(session.time.busy, session.time.idle)
        ) {
          return { kind: "pending", sessionID } as const;
        }
        return { kind: "clear" } as const;
      }),
  );

  const pending = states.flatMap((state) => (state.kind === "pending" ? [state.sessionID] : []));
  const failed = states.flatMap((state) => (state.kind === "failed" ? [state.sessionID] : []));
  const unavailable = states.flatMap((state) =>
    state.kind === "unavailable" ? [state.sessionID] : [],
  );
  const sessionIDs = [...pending, ...failed, ...unavailable];
  if (sessionIDs.length === 0) return { kind: "clear" };

  const problems = [
    pending.length === 0
      ? undefined
      : `reviewer sessions not finished: ${pending.join(", ")}. Wait for them, then retry.`,
    failed.length === 0
      ? undefined
      : `reviewer sessions failed or were interrupted: ${failed.join(", ")}. Retry after a replacement succeeds, or stop.`,
    unavailable.length === 0
      ? undefined
      : `reviewer session state could not be read, is missing, or belongs to another session: ${unavailable.join(", ")}. Retry the read, or stop.`,
  ]
    .filter((line) => line !== undefined)
    .join("\n");

  return unavailable.length > 0
    ? { kind: "unavailable", sessionIDs, problems }
    : failed.length > 0
      ? { kind: "failed", sessionIDs, problems }
      : { kind: "pending", sessionIDs, problems };
});
