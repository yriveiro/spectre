import type { DialogSelectOption } from "@opencode/plugin/tui/context";
import {
  DEFAULT_AGENT,
  DEFAULT_TIMEOUT_MS,
  isDefaultProfile,
  JEV_MODEL,
  judgeRef,
} from "../../tools/definitions/routing/index.ts";
import { isProfileEnabled, type Draft, type Profile } from "./data.ts";


export const isJevAvailable = (draft: Draft, decisions: ReadonlySet<string>): boolean =>
  decisions.has(judgeRef(draft.judge?.model));

export const matches = (
  query: string,
  options: readonly DialogSelectOption<string>[],
): readonly DialogSelectOption<string>[] => {
  const needle = query.trim().toLowerCase();
  if (needle === "") return options;
  return options.filter((one) =>
    `${one.title} ${one.description ?? ""} ${one.category ?? ""}`.toLowerCase().includes(needle),
  );
};

export type Edit =
  | {
      readonly kind: "effort";
      readonly profile: string;
      readonly effort: string;
      readonly pinned?: string | undefined;
    }
  | {
      readonly kind: "pin";
      readonly profile: string;
      readonly alias: string | undefined;
      readonly effort?: string | undefined;
    }
  | { readonly kind: "model"; readonly alias: string; readonly ref: string }
  | { readonly kind: "remove-model"; readonly alias: string }
  | {
      readonly kind: "move-model";
      readonly alias: string;
      readonly delta: -1 | 1;
    }
  | {
      readonly kind: "toggle-crosscheck";
      readonly alias: string;
      readonly enabled?: boolean | undefined;
    }
  | {
      readonly kind: "move-crosscheck";
      readonly alias: string;
      readonly delta: -1 | 1;
    }
  | {
      readonly kind: "toggle-profile";
      readonly profile: string;
      readonly enabled?: boolean | undefined;
    }
  | {
      readonly kind: "add-profile";
      readonly name: string;
      readonly effort: string;
      readonly match: string | undefined;
      readonly why: string | undefined;
    }
  | { readonly kind: "remove-profile"; readonly profile: string }
  | {
      readonly kind: "crosscheck";
      readonly profile: string;
      readonly crosscheck: Profile["crosscheck"];
    }
  | { readonly kind: "judge"; readonly enabled: boolean }
  | { readonly kind: "provider"; readonly provider: string };

const applyEffort = (
  draft: Draft,
  edit: Extract<Edit, { readonly kind: "effort" }>,
): Draft => ({
  ...draft,
  profiles: draft.profiles.map((one) =>
    one.name === edit.profile
      ? { ...one, effort: edit.effort, pinned: one.pinned ?? edit.pinned }
      : one,
  ),
});

const applyPin = (draft: Draft, edit: Extract<Edit, { readonly kind: "pin" }>): Draft => ({
  ...draft,
  profiles: draft.profiles.map((one) =>
    one.name === edit.profile
      ? { ...one, pinned: edit.alias, effort: edit.effort ?? one.effort }
      : one,
  ),
});

const applyToggleProfile = (
  draft: Draft,
  edit: Extract<Edit, { readonly kind: "toggle-profile" }>,
): Draft => ({
  ...draft,
  profiles: draft.profiles.map((one) =>
    one.name === edit.profile
      ? { ...one, enabled: edit.enabled ?? !isProfileEnabled(one) }
      : one,
  ),
});

const applyAddProfile = (
  draft: Draft,
  edit: Extract<Edit, { readonly kind: "add-profile" }>,
): Draft => ({
  ...draft,
  profiles: [
    ...draft.profiles,
    {
      name: edit.name,
      effort: edit.effort,
      match: edit.match,
      why: edit.why,
      crosscheck: undefined,
      agent: DEFAULT_AGENT,
      pinned: undefined,
      enabled: true,
    },
  ],
});

const applyRemoveProfile = (
  draft: Draft,
  edit: Extract<Edit, { readonly kind: "remove-profile" }>,
): Draft => {
  if (isDefaultProfile(edit.profile)) return draft;
  return {
    ...draft,
    profiles: draft.profiles.filter((one) => one.name !== edit.profile),
  };
};

const applyCrosscheck = (
  draft: Draft,
  edit: Extract<Edit, { readonly kind: "crosscheck" }>,
): Draft => ({
  ...draft,
  profiles: draft.profiles.map((one) =>
    one.name === edit.profile ? { ...one, crosscheck: edit.crosscheck } : one,
  ),
});

const applyJudge = (draft: Draft, edit: Extract<Edit, { readonly kind: "judge" }>): Draft => ({
  ...draft,
  judge: edit.enabled
    ? {
        kind: "jev",
        model: draft.judge?.model ?? JEV_MODEL,
        timeout: draft.judge?.timeout ?? DEFAULT_TIMEOUT_MS,
        threshold: draft.judge?.threshold,
      }
    : undefined,
});

const applyProvider = (
  draft: Draft,
  edit: Extract<Edit, { readonly kind: "provider" }>,
): Draft => {
  const models = draft.models.filter((one) => one.ref.startsWith(`${edit.provider}/`));
  const held = new Set(models.map((one) => one.alias));
  return {
    ...draft,
    provider: edit.provider,
    models: models.map((one, index) => ({ ...one, priority: index + 1 })),
    crosscheck: draft.crosscheck.filter((alias) => held.has(alias)),
    profiles: draft.profiles.map((one) =>
      one.pinned !== undefined && !held.has(one.pinned) ? { ...one, pinned: undefined } : one,
    ),
  };
};

const applyRemoveModel = (
  draft: Draft,
  edit: Extract<Edit, { readonly kind: "remove-model" }>,
): Draft => ({
  ...draft,
  models: draft.models
    .filter((one) => one.alias !== edit.alias)
    .map((one, index) => ({ ...one, priority: index + 1 })),
  crosscheck: draft.crosscheck.filter((alias) => alias !== edit.alias),
  profiles: draft.profiles.map((one) =>
    one.pinned === edit.alias ? { ...one, pinned: undefined } : one,
  ),
});

const applyMoveModel = (
  draft: Draft,
  edit: Extract<Edit, { readonly kind: "move-model" }>,
): Draft => {
  const at = draft.models.findIndex((one) => one.alias === edit.alias);
  const to = at + edit.delta;
  if (at === -1 || to < 0 || to >= draft.models.length) return draft;
  const models = [...draft.models];
  const [moved] = models.splice(at, 1);
  if (moved === undefined) return draft;
  models.splice(to, 0, moved);
  return {
    ...draft,
    models: models.map((one, index) => ({ ...one, priority: index + 1 })),
  };
};

const applyToggleCrosscheck = (
  draft: Draft,
  edit: Extract<Edit, { readonly kind: "toggle-crosscheck" }>,
): Draft => {
  const on = draft.crosscheck.includes(edit.alias);
  const enabled = edit.enabled ?? !on;
  if (enabled === on) return draft;
  return {
    ...draft,
    crosscheck: enabled
      ? [...draft.crosscheck, edit.alias]
      : draft.crosscheck.filter((alias) => alias !== edit.alias),
  };
};

const applyMoveCrosscheck = (
  draft: Draft,
  edit: Extract<Edit, { readonly kind: "move-crosscheck" }>,
): Draft => {
  const at = draft.crosscheck.indexOf(edit.alias);
  const to = at + edit.delta;
  if (at === -1 || to < 0 || to >= draft.crosscheck.length) return draft;
  const crosscheck = [...draft.crosscheck];
  const [moved] = crosscheck.splice(at, 1);
  if (moved === undefined) return draft;
  crosscheck.splice(to, 0, moved);
  return { ...draft, crosscheck };
};

const applyAddModel = (draft: Draft, edit: Extract<Edit, { readonly kind: "model" }>): Draft => ({
  ...draft,
  models: [
    ...draft.models,
    { alias: edit.alias, ref: edit.ref, priority: draft.models.length + 1 },
  ],
  crosscheck: draft.crosscheck.includes(edit.alias)
    ? draft.crosscheck
    : [...draft.crosscheck, edit.alias],
});

export const applied = (draft: Draft, edit: Edit): Draft => {
  switch (edit.kind) {
    case "effort":
      return applyEffort(draft, edit);
    case "pin":
      return applyPin(draft, edit);
    case "toggle-profile":
      return applyToggleProfile(draft, edit);
    case "add-profile":
      return applyAddProfile(draft, edit);
    case "remove-profile":
      return applyRemoveProfile(draft, edit);
    case "crosscheck":
      return applyCrosscheck(draft, edit);
    case "judge":
      return applyJudge(draft, edit);
    case "provider":
      return applyProvider(draft, edit);
    case "remove-model":
      return applyRemoveModel(draft, edit);
    case "move-model":
      return applyMoveModel(draft, edit);
    case "toggle-crosscheck":
      return applyToggleCrosscheck(draft, edit);
    case "move-crosscheck":
      return applyMoveCrosscheck(draft, edit);
    default:
      return applyAddModel(draft, edit);
  }
};
