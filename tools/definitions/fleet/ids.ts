const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MAX_LENGTH = 64;

export type InitiativeId = string & { readonly __fleetId: "initiative" };
export type EpicId = string & { readonly __fleetId: "epic" };
export type TaskId = string & { readonly __fleetId: "task" };
export type ItemId = InitiativeId | EpicId | TaskId;
export type ItemKind = "initiative" | "epic" | "task";

export type Parsed<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly problem: string };

const parse = <T extends string>(raw: string, prefix: string, kind: ItemKind): Parsed<T> => {
  if (raw.length > MAX_LENGTH) {
    return { ok: false, problem: `${kind} id is too long` };
  }
  if (!raw.startsWith(prefix)) {
    return { ok: false, problem: `${kind} id must start with "${prefix}"` };
  }
  const slug = raw.slice(prefix.length);
  if (!SLUG.test(slug)) {
    return { ok: false, problem: `${kind} id has an invalid slug` };
  }
  return { ok: true, value: raw as T };
};

export const parseInitiativeId = (raw: string): Parsed<InitiativeId> =>
  parse<InitiativeId>(raw, "ini-", "initiative");

export const parseEpicId = (raw: string): Parsed<EpicId> => parse<EpicId>(raw, "epi-", "epic");

export const parseTaskId = (raw: string): Parsed<TaskId> => parse<TaskId>(raw, "tsk-", "task");

export type ParsedItemId =
  | { readonly ok: true; readonly value: ItemId; readonly kind: ItemKind }
  | { readonly ok: false; readonly problem: string };

export const parseItemId = (raw: string): ParsedItemId => {
  if (raw.startsWith("ini-")) {
    const parsed = parseInitiativeId(raw);
    return parsed.ok ? { ...parsed, kind: "initiative" } : parsed;
  }
  if (raw.startsWith("epi-")) {
    const parsed = parseEpicId(raw);
    return parsed.ok ? { ...parsed, kind: "epic" } : parsed;
  }
  if (raw.startsWith("tsk-")) {
    const parsed = parseTaskId(raw);
    return parsed.ok ? { ...parsed, kind: "task" } : parsed;
  }
  return { ok: false, problem: `unknown item id prefix: ${raw}` };
};

export const KIND_DIRECTORY: Record<ItemKind, string> = {
  initiative: "initiatives",
  epic: "epics",
  task: "tasks",
};
