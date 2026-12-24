import type { SessionMessageInfo, SkillInfo } from "@opencode/client";
import { activeMessages } from "../render.ts";

/** How a skill entered the session: the model called the `skill` tool, the
 *  prompt carried it as an attachment, or the host activated it directly. */
export type SkillTrigger = "tool" | "prompt" | "direct";
export type SkillOrigin = "primary" | "subagent";

export const SKILL_TRIGGERS: ReadonlyArray<SkillTrigger> = ["tool", "prompt", "direct"];
export const PRIMARY_GLYPH = "◆";
export const SUBAGENT_GLYPH = "↳";

export type TriggerCounts = Readonly<Record<SkillTrigger, number>>;
export type SkillSide = { readonly loads: number; readonly byTrigger: TriggerCounts };

export type LoadedSkill = {
  readonly id: string;
  readonly name: string;
  readonly loads: number;
  readonly byTrigger: TriggerCounts;
  readonly primary: SkillSide;
  readonly subagent: SkillSide;
};

export type SkillReport = {
  /** Sorted by loads descending, then by name. */
  readonly loaded: ReadonlyArray<LoadedSkill>;
  readonly loads: number;
  readonly primaryLoads: number;
  readonly subagentLoads: number;
};

export type SkillRow = {
  readonly id: string;
  readonly name: string;
  readonly description?: string;
  readonly inCatalog: boolean;
  readonly loads: number;
  readonly byTrigger: TriggerCounts;
  readonly primary: SkillSide;
  readonly subagent: SkillSide;
};

export type SkillCounts = {
  readonly loaded: number;
  readonly catalog: number;
  readonly inCatalog: number;
  readonly orphans: number;
  readonly primary: number;
  readonly subagent: number;
};

type TriggerSnapshot = {
  readonly tool: number;
  readonly prompt: number;
  readonly direct: number;
};

export type SkillStatisticsSnapshot = {
  readonly root: string;
  readonly skills: ReadonlyArray<{
    readonly id: string;
    readonly name?: string;
    readonly primary: TriggerSnapshot;
    readonly subagent: TriggerSnapshot;
  }>;
};

type Entry = {
  id: string;
  name?: string;
  byOrigin: Record<SkillOrigin, Record<SkillTrigger, number>>;
};

type Recorder = (origin: SkillOrigin, trigger: SkillTrigger, id: string, name?: string) => void;

const stringField = (value: unknown, key: string): string | undefined => {
  if (typeof value !== "object" || value === null) return undefined;
  const field = (value as Readonly<Record<string, unknown>>)[key];
  return typeof field === "string" && field.length > 0 ? field : undefined;
};

const zeroTriggers = (): Record<SkillTrigger, number> => ({ tool: 0, prompt: 0, direct: 0 });

const recorderFor =
  (entries: Map<string, Entry>): Recorder =>
  (origin, trigger, id, name) => {
    const entry = entries.get(id) ?? {
      id,
      byOrigin: { primary: zeroTriggers(), subagent: zeroTriggers() },
    };
    entry.byOrigin[origin][trigger] += 1;
    if (name !== undefined && name.length > 0) entry.name = name;
    entries.set(id, entry);
  };

type UserMessage = Extract<SessionMessageInfo, { readonly type: "user" }>;
type AssistantMessage = Extract<SessionMessageInfo, { readonly type: "assistant" }>;

const recordPromptAttachments = (
  message: UserMessage,
  origin: SkillOrigin,
  record: Recorder,
): void => {
  const seen = new Set<string>();
  for (const attached of message.skills ?? []) {
    if (seen.has(attached.id)) continue;
    seen.add(attached.id);
    record(origin, "prompt", attached.id, attached.name);
  }
};

const recordToolCalls = (
  message: AssistantMessage,
  origin: SkillOrigin,
  record: Recorder,
): void => {
  for (const part of message.content) {
    if (part.type !== "tool" || part.name !== "skill") continue;
    if (part.state.status !== "completed") continue;
    const id = stringField(part.state.input, "id");
    if (id !== undefined) record(origin, "tool", id, stringField(part.state.metadata, "name"));
  }
};

const recordMessage = (
  message: SessionMessageInfo,
  origin: SkillOrigin,
  record: Recorder,
): void => {
  switch (message.type) {
    case "skill":
      record(origin, "direct", message.skill, message.name);
      break;
    case "user":
      recordPromptAttachments(message, origin, record);
      break;
    case "assistant":
      recordToolCalls(message, origin, record);
      break;
    default:
      break;
  }
};

const sideOf = (triggers: TriggerSnapshot): SkillSide => {
  const byTrigger: TriggerCounts = {
    tool: triggers.tool,
    prompt: triggers.prompt,
    direct: triggers.direct,
  };
  return {
    loads: byTrigger.tool + byTrigger.prompt + byTrigger.direct,
    byTrigger,
  };
};

const loadedSkillOf = (entry: Entry): LoadedSkill => {
  const primary = sideOf(entry.byOrigin.primary);
  const subagent = sideOf(entry.byOrigin.subagent);
  const byTrigger: TriggerCounts = {
    tool: primary.byTrigger.tool + subagent.byTrigger.tool,
    prompt: primary.byTrigger.prompt + subagent.byTrigger.prompt,
    direct: primary.byTrigger.direct + subagent.byTrigger.direct,
  };
  return {
    id: entry.id,
    name: entry.name ?? entry.id,
    loads: primary.loads + subagent.loads,
    byTrigger,
    primary,
    subagent,
  };
};

const sortLoaded = (loaded: ReadonlyArray<LoadedSkill>): ReadonlyArray<LoadedSkill> =>
  loaded.toSorted(
    (a, b) => b.loads - a.loads || a.name.localeCompare(b.name) || a.id.localeCompare(b.id),
  );

const reportOf = (loadedInput: ReadonlyArray<LoadedSkill>): SkillReport => {
  const loaded = sortLoaded(loadedInput);
  return {
    loaded,
    loads: loaded.reduce((sum, one) => sum + one.loads, 0),
    primaryLoads: loaded.reduce((sum, one) => sum + one.primary.loads, 0),
    subagentLoads: loaded.reduce((sum, one) => sum + one.subagent.loads, 0),
  };
};

type UsageSource = {
  readonly origin: SkillOrigin;
  readonly messages: ReadonlyArray<SessionMessageInfo>;
  readonly boundary?: string;
};

const reportFromSources = (sources: ReadonlyArray<UsageSource>): SkillReport => {
  const entries = new Map<string, Entry>();
  const record = recorderFor(entries);
  for (const source of sources) {
    for (const message of activeMessages(source.messages, source.boundary)) {
      recordMessage(message, source.origin, record);
    }
  }
  return reportOf([...entries.values()].map(loadedSkillOf));
};

export const skillUsage = (
  messages: ReadonlyArray<SessionMessageInfo>,
  boundary?: string,
): SkillReport =>
  reportFromSources([
    { origin: "primary", messages, ...(boundary === undefined ? {} : { boundary }) },
  ]);

export const skillUsageByFamily = (sources: ReadonlyArray<UsageSource>): SkillReport =>
  reportFromSources(sources);

export const skillUsageFromStatistics = (stats: SkillStatisticsSnapshot): SkillReport => {
  const loaded = stats.skills.flatMap((row): Array<LoadedSkill> => {
    const primary = sideOf(row.primary);
    const subagent = sideOf(row.subagent);
    const loads = primary.loads + subagent.loads;
    if (loads === 0) return [];
    const byTrigger: TriggerCounts = {
      tool: primary.byTrigger.tool + subagent.byTrigger.tool,
      prompt: primary.byTrigger.prompt + subagent.byTrigger.prompt,
      direct: primary.byTrigger.direct + subagent.byTrigger.direct,
    };
    return [
      {
        id: row.id,
        name: row.name !== undefined && row.name.length > 0 ? row.name : row.id,
        loads,
        byTrigger,
        primary,
        subagent,
      },
    ];
  });
  return reportOf(loaded);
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
        primary: one.primary,
        subagent: one.subagent,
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
  const splitByCatalog = catalog !== undefined && catalog.length > 0;
  const primary = report.loaded.filter(
    (one) => one.primary.loads > 0 && (!splitByCatalog || listed.has(one.id)),
  ).length;
  const subagent = report.loaded.filter(
    (one) => one.subagent.loads > 0 && (!splitByCatalog || listed.has(one.id)),
  ).length;
  return {
    loaded: report.loaded.length,
    catalog: catalog?.length ?? 0,
    inCatalog,
    orphans: catalog === undefined ? 0 : report.loaded.length - inCatalog,
    primary,
    subagent,
  };
};

export const loadSplit = (one: Pick<SkillRow, "primary" | "subagent">): string =>
  `${PRIMARY_GLYPH} ×${one.primary.loads} ${SUBAGENT_GLYPH} ×${one.subagent.loads}`;
