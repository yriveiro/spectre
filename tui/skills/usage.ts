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
};

export type SkillCounts = {
  readonly loaded: number;
  readonly catalog: number;
  readonly inCatalog: number;
  readonly orphans: number;
};

type Entry = {
  id: string;
  name?: string;
  byTrigger: Record<SkillTrigger, number>;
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
      };
    })
    .sort((a, b) => b.loads - a.loads || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));

  return {
    loaded,
    loads: loaded.reduce((sum, one) => sum + one.loads, 0),
  };
};

/**
 * The skills this session loaded, joined to the catalog entry when the
 * catalog lists the id. A loaded skill the catalog does not list stays as a
 * row of its own: the transcript says it ran, and the table must not pretend
 * otherwise. Unloaded catalog entries stay out of the panel.
 */
export const skillRows = (
  catalog: ReadonlyArray<SkillInfo> | undefined,
  report: SkillReport,
): ReadonlyArray<SkillRow> => {
  const infoByID = new Map((catalog ?? []).map((one) => [one.id, one]));
  return report.loaded
    .map((one): SkillRow => {
      const info = infoByID.get(one.id);
      return {
        id: one.id,
        name: info?.name ?? one.name,
        ...(info?.description === undefined ? {} : { description: info.description }),
        inCatalog: info !== undefined,
        loads: one.loads,
        byTrigger: one.byTrigger,
      };
    })
    .sort((a, b) => b.loads - a.loads || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
};

export const skillCounts = (
  catalog: ReadonlyArray<SkillInfo> | undefined,
  report: SkillReport,
): SkillCounts => {
  const listed = new Set((catalog ?? []).map((one) => one.id));
  const inCatalog = report.loaded.filter((one) => listed.has(one.id)).length;
  return {
    loaded: report.loaded.length,
    catalog: catalog?.length ?? 0,
    inCatalog,
    orphans: catalog === undefined ? 0 : report.loaded.length - inCatalog,
  };
};
