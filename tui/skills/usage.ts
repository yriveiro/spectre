import type { SessionMessageInfo, SkillInfo } from "@opencode/client";
import { activeMessages } from "../render.ts";

/** How a skill entered the session: the model called the `skill` tool, the
 *  prompt carried it as an attachment, or the host activated it directly. */
export type SkillTrigger = "tool" | "prompt" | "direct";

export type LoadedSkill = {
  readonly id: string;
  readonly name: string;
  readonly loads: number;
  readonly byTrigger: Readonly<Record<SkillTrigger, number>>;
  readonly last?: SkillTrigger;
};

export type SkillReport = {
  /** Sorted by loads descending, then by name. */
  readonly loaded: ReadonlyArray<LoadedSkill>;
  readonly loads: number;
};

export type SkillRow = {
  readonly id: string;
  readonly name: string;
  readonly description?: string;
  readonly inCatalog: boolean;
  readonly loads: number;
  readonly byTrigger: Readonly<Record<SkillTrigger, number>>;
  readonly last?: SkillTrigger;
};

type Entry = {
  id: string;
  name?: string;
  byTrigger: Record<SkillTrigger, number>;
  last?: SkillTrigger;
};

const stringField = (value: unknown, key: string): string | undefined => {
  if (typeof value !== "object" || value === null) return undefined;
  const field = (value as Readonly<Record<string, unknown>>)[key];
  return typeof field === "string" && field.length > 0 ? field : undefined;
};

const zeroTriggers = (): Record<SkillTrigger, number> => ({ tool: 0, prompt: 0, direct: 0 });

type Recorder = (id: string, trigger: SkillTrigger, name?: string) => void;

const recorderFor =
  (entries: Map<string, Entry>): Recorder =>
  (id, trigger, name) => {
    const entry = entries.get(id) ?? { id, byTrigger: zeroTriggers() };
    entry.byTrigger[trigger] += 1;
    entry.last = trigger;
    if (name !== undefined && name.length > 0) entry.name = name;
    entries.set(id, entry);
  };

type UserMessage = Extract<SessionMessageInfo, { readonly type: "user" }>;
type AssistantMessage = Extract<SessionMessageInfo, { readonly type: "assistant" }>;

const recordPromptAttachments = (message: UserMessage, record: Recorder): void => {
  const seen = new Set<string>();
  for (const attached of message.skills ?? []) {
    if (seen.has(attached.id)) continue;
    seen.add(attached.id);
    record(attached.id, "prompt", attached.name);
  }
};

const recordToolCalls = (message: AssistantMessage, record: Recorder): void => {
  for (const part of message.content) {
    if (part.type !== "tool" || part.name !== "skill") continue;
    if (part.state.status !== "completed") continue;
    const id = stringField(part.state.input, "id");
    if (id !== undefined) record(id, "tool", stringField(part.state.metadata, "name"));
  }
};

const recordMessage = (message: SessionMessageInfo, record: Recorder): void => {
  switch (message.type) {
    case "skill":
      record(message.skill, "direct", message.name);
      break;
    case "user":
      recordPromptAttachments(message, record);
      break;
    case "assistant":
      recordToolCalls(message, record);
      break;
    default:
      break;
  }
};

export const skillUsage = (
  messages: ReadonlyArray<SessionMessageInfo>,
  boundary?: string,
): SkillReport => {
  const entries = new Map<string, Entry>();
  const record = recorderFor(entries);
  for (const message of activeMessages(messages, boundary)) recordMessage(message, record);

  const loaded = [...entries.values()]
    .map((entry): LoadedSkill => {
      const loads = entry.byTrigger.tool + entry.byTrigger.prompt + entry.byTrigger.direct;
      return {
        id: entry.id,
        name: entry.name ?? entry.id,
        loads,
        byTrigger: entry.byTrigger,
        ...(entry.last === undefined ? {} : { last: entry.last }),
      };
    })
    .sort((a, b) => b.loads - a.loads || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));

  return {
    loaded,
    loads: loaded.reduce((sum, one) => sum + one.loads, 0),
  };
};

/**
 * Every catalog skill joined with what the session loaded of it, loaded
 * first. A skill the session loaded but the catalog no longer lists stays
 * as a row of its own: the transcript says it ran, and the table must not
 * pretend otherwise.
 */
export const skillRows = (
  catalog: ReadonlyArray<SkillInfo>,
  report: SkillReport,
): ReadonlyArray<SkillRow> => {
  const loadedByID = new Map(report.loaded.map((one) => [one.id, one]));
  const rows: Array<SkillRow> = catalog.map((info) => {
    const hit = loadedByID.get(info.id);
    return {
      id: info.id,
      name: info.name,
      ...(info.description === undefined ? {} : { description: info.description }),
      inCatalog: true,
      loads: hit?.loads ?? 0,
      byTrigger: hit?.byTrigger ?? zeroTriggers(),
      ...(hit?.last === undefined ? {} : { last: hit.last }),
    };
  });
  for (const hit of report.loaded) {
    if (rows.some((row) => row.id === hit.id)) continue;
    rows.push({
      id: hit.id,
      name: hit.name,
      inCatalog: false,
      loads: hit.loads,
      byTrigger: hit.byTrigger,
      ...(hit.last === undefined ? {} : { last: hit.last }),
    });
  }
  return rows.sort(
    (a, b) =>
      Number(b.loads > 0) - Number(a.loads > 0) ||
      b.loads - a.loads ||
      a.name.localeCompare(b.name) ||
      a.id.localeCompare(b.id),
  );
};
