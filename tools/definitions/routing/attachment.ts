export const PROFILE_ATTACHMENT_KEY = "spectreProfile";

export type ProfileAttachment = {
  readonly profile: string;
  readonly agent: string;
  readonly ref: string;
  readonly crosscheck: boolean;
};

export type ProfileChoice = {
  readonly profile: string;
  readonly agent: string;
  readonly ref: string;
  readonly crosscheck?: string | undefined;
};

export type ClaimChoiceResult =
  | { readonly status: "claimed"; readonly attachment: ProfileAttachment }
  | { readonly status: "missing" }
  | {
      readonly status: "forbidden";
      readonly reason: "agent" | "model" | "consumed";
      readonly detail: string;
    };

type PendingChoice = {
  readonly profile: string;
  readonly agent: string;
  readonly ref: string;
  readonly crosscheck: string | undefined;
  readonly primaryUsed: boolean;
  readonly crosscheckUsed: boolean;
};

const MAX_PENDING_CHOICES = 256;
const pending = new Map<string, PendingChoice>();

export const rememberChoice = (sessionID: string, choice: ProfileChoice | undefined): void => {
  if (choice === undefined) {
    pending.delete(sessionID);
    return;
  }
  if (!pending.has(sessionID) && pending.size >= MAX_PENDING_CHOICES) {
    const oldest = pending.keys().next().value;
    if (oldest !== undefined) pending.delete(oldest);
  }
  pending.set(sessionID, {
    profile: choice.profile,
    agent: choice.agent,
    ref: choice.ref,
    crosscheck:
      typeof choice.crosscheck === "string" && choice.crosscheck.trim() !== ""
        ? choice.crosscheck
        : undefined,
    primaryUsed: false,
    crosscheckUsed: false,
  });
};

export const claimChoice = (
  sessionID: string,
  agent: string,
  modelRef: string,
): ClaimChoiceResult => {
  const entry = pending.get(sessionID);
  if (entry === undefined) return { status: "missing" };
  if (agent !== entry.agent)
    return {
      status: "forbidden",
      reason: "agent",
      detail: `pending profile "${entry.profile}" targets agent "${entry.agent}", not "${agent}"`,
    };
  const primaryMatches = entry.ref === modelRef;
  const crosscheckMatches = entry.crosscheck !== undefined && entry.crosscheck === modelRef;
  if (!primaryMatches && !crosscheckMatches)
    return {
      status: "forbidden",
      reason: "model",
      detail: `pending profile "${entry.profile}" does not offer model "${modelRef}" for agent "${agent}"`,
    };
  const usePrimary = primaryMatches && !entry.primaryUsed;
  const useCrosscheck = !usePrimary && crosscheckMatches && !entry.crosscheckUsed;
  if (!usePrimary && !useCrosscheck)
    return {
      status: "forbidden",
      reason: "consumed",
      detail: `model "${modelRef}" for agent "${agent}" from profile "${entry.profile}" was already consumed`,
    };
  pending.set(
    sessionID,
    usePrimary ? { ...entry, primaryUsed: true } : { ...entry, crosscheckUsed: true },
  );
  return {
    status: "claimed",
    attachment: {
      profile: entry.profile,
      agent: entry.agent,
      ref: modelRef,
      crosscheck: useCrosscheck,
    },
  };
};

const isAttachment = (value: unknown): value is ProfileAttachment => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.profile === "string" &&
    row.profile.trim() !== "" &&
    typeof row.agent === "string" &&
    row.agent.trim() !== "" &&
    typeof row.ref === "string" &&
    row.ref.trim() !== "" &&
    typeof row.crosscheck === "boolean"
  );
};

export const profileAttachmentsOf = (metadata: unknown): ReadonlyArray<ProfileAttachment> => {
  if (typeof metadata !== "object" || metadata === null || Array.isArray(metadata)) return [];
  const stored = (metadata as Record<string, unknown>)[PROFILE_ATTACHMENT_KEY];
  if (typeof stored !== "object" || stored === null || Array.isArray(stored)) return [];
  const record = stored as Record<string, unknown>;
  if (!isAttachment(record.current) || !Array.isArray(record.history)) return [];
  const history: Array<ProfileAttachment> = [];
  for (const item of record.history) {
    if (!isAttachment(item)) return [];
    history.push(item);
  }
  return [record.current, ...history];
};
