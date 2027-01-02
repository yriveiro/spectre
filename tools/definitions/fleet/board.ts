import { isPlainRecord } from "./checks";
import {
  type EpicId,
  type InitiativeId,
  type ItemId,
  type ItemKind,
  KIND_DIRECTORY,
  parseEpicId,
  parseInitiativeId,
  parseItemId,
  parseTaskId,
  type TaskId,
} from "./ids";
import type { QualityEntry } from "./quality";

export type ItemState = "open" | "claimed" | "done" | "cancelled";
export const ITEM_STATES: ReadonlyArray<ItemState> = ["open", "claimed", "done", "cancelled"];

export type EngineerType = "worker" | "refactor";
export const ENGINEER_TYPES: ReadonlyArray<EngineerType> = ["worker", "refactor"];

export type Claim = {
  readonly sessionID: string;
  readonly claimedAt: string;
  readonly worktree?: string;
  readonly workerSessionID?: string;
};

type BaseItem<Id extends ItemId> = {
  readonly id: Id;
  readonly title: string;
  readonly outcome: string;
  readonly acceptanceCriteria: ReadonlyArray<string>;
  readonly dependsOn: ReadonlyArray<Id>;
  readonly state: ItemState;
  readonly claim?: Claim;
  readonly scope: string;
  readonly deliverable: string;
  readonly quality: ReadonlyArray<QualityEntry>;
};

export type Initiative = BaseItem<InitiativeId> & {
  readonly kind: "initiative";
  readonly managerSessionID?: string;
};
export type Epic = BaseItem<EpicId> & {
  readonly kind: "epic";
  readonly initiative: InitiativeId;
};
export type Task = BaseItem<TaskId> & {
  readonly kind: "task";
  readonly epic: EpicId;
  readonly engineer?: EngineerType;
};
export type BoardItem = Initiative | Epic | Task;

export type Board = {
  readonly initiatives: ReadonlyArray<Initiative>;
  readonly epics: ReadonlyArray<Epic>;
  readonly tasks: ReadonlyArray<Task>;
};

export type BoardCounts = {
  readonly initiatives: number;
  readonly epics: number;
  readonly tasks: number;
};

type ItemForKind<K extends ItemKind> = K extends "initiative"
  ? Initiative
  : K extends "epic"
    ? Epic
    : Task;

export type ParseItemResult<Item extends BoardItem = BoardItem> = {
  readonly item?: Item;
  readonly problems: ReadonlyArray<string>;
};

const isNonEmptyString = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0;

const isOneLine = (value: string): boolean => !value.includes("\n") && !value.includes("\r");

const filePath = (kind: ItemKind, filename: string): string =>
  `${KIND_DIRECTORY[kind]}/${filename}`;

const allowedKeys = (kind: ItemKind): ReadonlyArray<string> => {
  const common = [
    "id",
    "title",
    "outcome",
    "acceptanceCriteria",
    "dependsOn",
    "state",
    "claim",
    "scope",
    "deliverable",
    "quality",
  ];
  if (kind === "epic") return [...common, "initiative"];
  if (kind === "task") return [...common, "epic", "engineer"];
  return [...common, "managerSessionID"];
};

const parseIdForKind = (kind: ItemKind, raw: unknown): { id?: ItemId; problems: string[] } => {
  if (typeof raw !== "string") return { problems: ["id: must be a string"] };
  const parsed =
    kind === "initiative"
      ? parseInitiativeId(raw)
      : kind === "epic"
        ? parseEpicId(raw)
        : parseTaskId(raw);
  return parsed.ok ? { id: parsed.value, problems: [] } : { problems: [`id: ${parsed.problem}`] };
};

const parseDependsOn = (
  kind: ItemKind,
  raw: unknown,
): { ids?: ReadonlyArray<ItemId>; problems: string[] } => {
  if (!Array.isArray(raw)) return { problems: ["dependsOn: must be an array"] };
  const problems: string[] = [];
  const ids: ItemId[] = [];
  for (const [index, entry] of raw.entries()) {
    if (typeof entry !== "string") {
      problems.push(`dependsOn[${index}]: must be a string`);
      continue;
    }
    const parsed = parseItemId(entry);
    if (!parsed.ok) {
      problems.push(`dependsOn[${index}]: ${parsed.problem}`);
      continue;
    }
    if (parsed.kind !== kind) {
      problems.push(`dependsOn[${index}]: must be a ${kind} id`);
      continue;
    }
    ids.push(parsed.value);
  }
  return problems.length === 0 ? { ids, problems } : { problems };
};

const parseOptionalLineField = (
  raw: Record<string, unknown>,
  field: string,
  problems: string[],
): string | undefined => {
  const value = raw[field];
  if (value === undefined) return undefined;
  if (!isNonEmptyString(value) || !isOneLine(value)) {
    problems.push(`claim.${field}: must be one non-empty line`);
    return undefined;
  }
  return value.trim();
};

const parseClaim = (
  raw: unknown,
  state: unknown,
): { readonly claim?: Claim; readonly problems: string[] } => {
  if (raw === undefined) return { problems: [] };
  if (state !== "claimed") {
    return { problems: ["claim: only allowed when state is claimed"] };
  }
  if (!isPlainRecord(raw)) return { problems: ["claim: must be an object"] };
  const problems: string[] = [];
  const allowed = new Set(["sessionID", "claimedAt", "worktree", "workerSessionID"]);
  const unknown = Object.keys(raw).filter((key) => !allowed.has(key));
  if (unknown.length > 0) problems.push(`claim: unknown key ${unknown.join(", ")}`);
  const sessionID = parseOptionalLineField(raw, "sessionID", problems);
  if (raw.sessionID === undefined) problems.push("claim.sessionID: must be one non-empty line");
  const claimedAt = parseOptionalLineField(raw, "claimedAt", problems);
  if (raw.claimedAt === undefined) problems.push("claim.claimedAt: must be one non-empty line");
  else if (claimedAt !== undefined && !Number.isFinite(Date.parse(claimedAt))) {
    problems.push("claim.claimedAt: must be a valid timestamp");
  }
  const worktree = parseOptionalLineField(raw, "worktree", problems);
  const workerSessionID = parseOptionalLineField(raw, "workerSessionID", problems);
  if (problems.length > 0 || sessionID === undefined || claimedAt === undefined) {
    return { problems };
  }
  return {
    claim: {
      sessionID,
      claimedAt,
      ...(worktree === undefined ? {} : { worktree }),
      ...(workerSessionID === undefined ? {} : { workerSessionID }),
    },
    problems: [],
  };
};

const parseQualityBlock = (raw: unknown): { entries: QualityEntry[]; problems: string[] } => {
  if (!Array.isArray(raw) || raw.length === 0) {
    return { entries: [], problems: ["quality: must be a non-empty array"] };
  }
  const problems: string[] = [];
  const entries: QualityEntry[] = [];
  for (const [index, entry] of raw.entries()) {
    if (!isPlainRecord(entry)) {
      problems.push(`quality[${index}]: must be an object`);
      continue;
    }
    const keys = Object.keys(entry);
    const unknown = keys.filter((key) => key !== "skill" && key !== "reason");
    if (unknown.length > 0) {
      problems.push(`quality[${index}]: unknown key ${unknown.join(", ")}`);
      continue;
    }
    const skill = entry.skill;
    const reason = entry.reason;
    if (!isNonEmptyString(skill)) {
      problems.push(`quality[${index}].skill: must be a non-empty string`);
      continue;
    }
    if (!isNonEmptyString(reason) || !isOneLine(reason) || reason.trim().length > 240) {
      problems.push(`quality[${index}].reason: must be one non-empty line up to 240 chars`);
      continue;
    }
    entries.push({ skill, reason: reason.trim() });
  }
  if (problems.length > 0) return { entries: [], problems };
  return { entries, problems };
};

const qualitySemanticProblems = (
  entries: ReadonlyArray<QualityEntry>,
  kind: ItemKind,
  filename: string,
  knownSkills: ReadonlySet<string>,
): string[] => {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    if (seen.has(entry.skill)) {
      problems.push(`${filePath(kind, filename)}: duplicate skill ${entry.skill}`);
    }
    seen.add(entry.skill);
    if (!knownSkills.has(entry.skill)) {
      problems.push(`${filePath(kind, filename)}: unknown skill ${entry.skill}`);
    }
  }
  return problems;
};

export const parseItemFile = <K extends ItemKind>(
  kind: K,
  filename: string,
  text: string,
  knownSkills: ReadonlySet<string>,
): ParseItemResult<ItemForKind<K>> => {
  const where = filePath(kind, filename);
  if (!filename.endsWith(".jsonc")) {
    return { problems: [`${where}: file must end with .jsonc`] };
  }
  let raw: unknown;
  try {
    raw = Bun.JSONC.parse(text);
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause);
    return { problems: [`${where}: malformed JSONC: ${message}`] };
  }
  if (!isPlainRecord(raw)) return { problems: [`${where}: item must be an object`] };

  const shape: string[] = [];
  const allowed = new Set(allowedKeys(kind));
  for (const key of Object.keys(raw)) {
    if (!allowed.has(key)) shape.push(`unknown key ${key}`);
  }

  const id = parseIdForKind(kind, raw.id);
  shape.push(...id.problems);
  if (id.id !== undefined) {
    const stem = filename.slice(0, -".jsonc".length);
    if (stem !== id.id) shape.push(`filename must match id ${id.id}`);
  }
  if (
    typeof raw.title !== "string" ||
    !isOneLine(raw.title) ||
    raw.title.trim().length === 0 ||
    raw.title.trim().length > 200
  ) {
    shape.push(`title: must be one non-empty line up to 200 chars`);
  }
  if (
    typeof raw.outcome !== "string" ||
    raw.outcome.trim().length === 0 ||
    raw.outcome.length > 2000
  ) {
    shape.push(`outcome: must be non-empty up to 2000 chars`);
  }
  if (!Array.isArray(raw.acceptanceCriteria) || raw.acceptanceCriteria.length === 0) {
    shape.push(`acceptanceCriteria: must be a non-empty array`);
  } else {
    for (const [index, entry] of raw.acceptanceCriteria.entries()) {
      if (
        typeof entry !== "string" ||
        !isOneLine(entry) ||
        entry.trim().length === 0 ||
        entry.trim().length > 500
      ) {
        shape.push(`acceptanceCriteria[${index}]: must be one non-empty line up to 500 chars`);
      }
    }
  }
  const depends = parseDependsOn(kind, raw.dependsOn);
  shape.push(...depends.problems);
  if (typeof raw.state !== "string" || !ITEM_STATES.includes(raw.state as ItemState)) {
    shape.push(`state: must be one of ${ITEM_STATES.join(", ")}`);
  }
  const claim = parseClaim(raw.claim, raw.state);
  shape.push(...claim.problems);
  if (
    typeof raw.scope !== "string" ||
    !isOneLine(raw.scope) ||
    raw.scope.trim().length === 0 ||
    raw.scope.trim().length > 1000
  ) {
    shape.push(`scope: must be one non-empty line up to 1000 chars`);
  }
  if (
    typeof raw.deliverable !== "string" ||
    !isOneLine(raw.deliverable) ||
    raw.deliverable.trim().length === 0 ||
    raw.deliverable.trim().length > 500
  ) {
    shape.push(`deliverable: must be one non-empty line up to 500 chars`);
  }
  const quality = parseQualityBlock(raw.quality);
  shape.push(...quality.problems);

  let parent: { key: "initiative" | "epic"; id: InitiativeId | EpicId } | undefined;
  let managerSessionID: string | undefined;
  if (kind === "initiative" && raw.managerSessionID !== undefined) {
    if (!isNonEmptyString(raw.managerSessionID) || !isOneLine(raw.managerSessionID)) {
      shape.push("managerSessionID: must be one non-empty line");
    } else {
      managerSessionID = raw.managerSessionID.trim();
    }
  }
  if (kind === "epic") {
    if (typeof raw.initiative !== "string") shape.push(`initiative: must be an initiative id`);
    else {
      const parsed = parseInitiativeId(raw.initiative);
      if (!parsed.ok) shape.push(`initiative: ${parsed.problem}`);
      else parent = { key: "initiative", id: parsed.value };
    }
  }
  let engineer: EngineerType | undefined;
  if (kind === "task") {
    if (typeof raw.epic !== "string") shape.push(`epic: must be an epic id`);
    else {
      const parsed = parseEpicId(raw.epic);
      if (!parsed.ok) shape.push(`epic: ${parsed.problem}`);
      else parent = { key: "epic", id: parsed.value };
    }
    if (raw.engineer !== undefined) {
      if (
        typeof raw.engineer !== "string" ||
        !ENGINEER_TYPES.includes(raw.engineer as EngineerType)
      ) {
        shape.push(`engineer: must be one of ${ENGINEER_TYPES.join(", ")}`);
      } else {
        engineer = raw.engineer as EngineerType;
      }
    }
  }

  if (shape.length > 0) {
    return { problems: shape.map((one) => `${where}: ${one}`) };
  }

  const semantic = qualitySemanticProblems(quality.entries, kind, filename, knownSkills);
  const base = {
    id: id.id as ItemId,
    title: (raw.title as string).trim(),
    outcome: (raw.outcome as string).trim(),
    acceptanceCriteria: (raw.acceptanceCriteria as string[]).map((one) => one.trim()),
    dependsOn: depends.ids ?? [],
    state: raw.state as ItemState,
    ...(claim.claim === undefined ? {} : { claim: claim.claim }),
    scope: (raw.scope as string).trim(),
    deliverable: (raw.deliverable as string).trim(),
    quality: quality.entries,
  };
  if (kind === "initiative") {
    const item: Initiative = {
      ...base,
      id: base.id as InitiativeId,
      dependsOn: base.dependsOn as InitiativeId[],
      kind: "initiative",
      ...(managerSessionID === undefined ? {} : { managerSessionID }),
    };
    return { item: item as ItemForKind<K>, problems: semantic };
  }
  if (kind === "epic") {
    const item: Epic = {
      ...base,
      id: base.id as EpicId,
      dependsOn: base.dependsOn as EpicId[],
      kind: "epic",
      initiative: parent?.id as InitiativeId,
    };
    return { item: item as ItemForKind<K>, problems: semantic };
  }
  const item: Task = {
    ...base,
    id: base.id as TaskId,
    dependsOn: base.dependsOn as TaskId[],
    kind: "task",
    epic: parent?.id as EpicId,
    ...(engineer === undefined ? {} : { engineer }),
  };
  return { item: item as ItemForKind<K>, problems: semantic };
};

const findCycle = (edges: ReadonlyMap<string, ReadonlyArray<string>>): string[] | undefined => {
  const state = new Map<string, "visiting" | "done">();
  const stack: string[] = [];
  const visit = (node: string): string[] | undefined => {
    const seen = state.get(node);
    if (seen === "done") return undefined;
    if (seen === "visiting") {
      const start = stack.indexOf(node);
      return [...stack.slice(start), node];
    }
    state.set(node, "visiting");
    stack.push(node);
    for (const next of edges.get(node) ?? []) {
      const found = visit(next);
      if (found !== undefined) return found;
    }
    stack.pop();
    state.set(node, "done");
    return undefined;
  };
  for (const node of [...edges.keys()].toSorted()) {
    const found = visit(node);
    if (found !== undefined) return found;
  }
  return undefined;
};

export const validateBoard = (board: Board, _knownSkills: ReadonlySet<string>): string[] => {
  const problems: string[] = [];
  const initiatives = new Map(board.initiatives.map((item) => [item.id as string, item]));
  const epics = new Map(board.epics.map((item) => [item.id as string, item]));
  const tasks = new Map(board.tasks.map((item) => [item.id as string, item]));

  for (const [kind, items] of [
    ["initiative", board.initiatives],
    ["epic", board.epics],
    ["task", board.tasks],
  ] as const) {
    const seen = new Set<string>();
    for (const item of items) {
      if (seen.has(item.id)) problems.push(`${KIND_DIRECTORY[kind]}: duplicate id ${item.id}`);
      seen.add(item.id);
    }
  }

  for (const epic of board.epics) {
    if (!initiatives.has(epic.initiative)) {
      problems.push(
        `${KIND_DIRECTORY.epic}/${epic.id}.jsonc: missing initiative ${epic.initiative}`,
      );
    }
  }
  for (const task of board.tasks) {
    if (!epics.has(task.epic)) {
      problems.push(`${KIND_DIRECTORY.task}/${task.id}.jsonc: missing epic ${task.epic}`);
    }
  }

  const checkEdges = <T extends { readonly id: string; readonly dependsOn: ReadonlyArray<string> }>(
    kind: ItemKind,
    items: ReadonlyArray<T>,
    index: ReadonlyMap<string, T>,
  ) => {
    const edges = new Map<string, ReadonlyArray<string>>();
    for (const item of items) {
      for (const dep of item.dependsOn) {
        if (!index.has(dep)) {
          problems.push(`${KIND_DIRECTORY[kind]}/${item.id}.jsonc: missing dependency ${dep}`);
        }
      }
      edges.set(item.id, item.dependsOn.filter((dep) => index.has(dep)).toSorted());
    }
    const cycle = findCycle(edges);
    if (cycle !== undefined) {
      problems.push(`${KIND_DIRECTORY[kind]}: dependency cycle ${cycle.join(" -> ")}`);
    }
  };
  checkEdges("initiative", board.initiatives, initiatives);
  checkEdges("epic", board.epics, epics);
  checkEdges("task", board.tasks, tasks);

  for (const task of board.tasks) {
    if (task.state !== "done") continue;
    for (const dep of task.dependsOn) {
      const item = tasks.get(dep);
      if (item === undefined || item.state !== "done") {
        problems.push(
          `${KIND_DIRECTORY.task}/${task.id}.jsonc: done task depends on non-done ${dep}`,
        );
      }
    }
  }
  for (const epic of board.epics) {
    if (epic.state !== "done") continue;
    for (const dep of epic.dependsOn) {
      const item = epics.get(dep);
      if (item === undefined || item.state !== "done") {
        problems.push(
          `${KIND_DIRECTORY.epic}/${epic.id}.jsonc: done epic depends on non-done ${dep}`,
        );
      }
    }
    for (const task of board.tasks) {
      if (task.epic === epic.id && task.state !== "done" && task.state !== "cancelled") {
        problems.push(
          `${KIND_DIRECTORY.epic}/${epic.id}.jsonc: done epic holds open task ${task.id}`,
        );
      }
    }
  }
  for (const initiative of board.initiatives) {
    if (initiative.state !== "done") continue;
    for (const epic of board.epics) {
      if (
        epic.initiative === initiative.id &&
        epic.state !== "done" &&
        epic.state !== "cancelled"
      ) {
        problems.push(
          `${KIND_DIRECTORY.initiative}/${initiative.id}.jsonc: done initiative holds open epic ${epic.id}`,
        );
      }
    }
  }
  return problems;
};

export const serializeItem = (item: BoardItem): string => {
  const ordered: Record<string, unknown> = {
    id: item.id,
    title: item.title,
    outcome: item.outcome,
    acceptanceCriteria: item.acceptanceCriteria,
    dependsOn: item.dependsOn,
    state: item.state,
    ...(item.claim === undefined ? {} : { claim: item.claim }),
    scope: item.scope,
    deliverable: item.deliverable,
    quality: item.quality,
  };
  if (item.kind === "initiative" && item.managerSessionID !== undefined) {
    ordered.managerSessionID = item.managerSessionID;
  }
  if (item.kind === "epic") ordered.initiative = item.initiative;
  if (item.kind === "task") {
    ordered.epic = item.epic;
    if (item.engineer !== undefined) ordered.engineer = item.engineer;
  }
  return `${JSON.stringify(ordered, null, 2)}\n`;
};

export const initiativeOf = (board: Board, item: BoardItem): InitiativeId | undefined => {
  if (item.kind === "initiative") return item.id;
  if (item.kind === "epic") return item.initiative;
  return board.epics.find((epic) => epic.id === item.epic)?.initiative;
};

export const filterBoardByInitiative = (board: Board, initiative: string): Board => {
  const initiatives = board.initiatives.filter((item) => item.id === initiative);
  const epics = board.epics.filter((epic) => epic.initiative === initiative);
  const epicIds = new Set(epics.map((epic) => epic.id));
  const tasks = board.tasks.filter((task) => epicIds.has(task.epic));
  return { initiatives, epics, tasks };
};

export type BoardFile = {
  readonly kind: ItemKind;
  readonly filename: string;
  readonly text: string;
};

export const parseBoardFiles = (
  files: ReadonlyArray<BoardFile>,
  knownSkills: ReadonlySet<string>,
): {
  readonly board: Board;
  readonly problems: ReadonlyArray<string>;
  readonly counts: BoardCounts;
} => {
  const initiatives: Initiative[] = [];
  const epics: Epic[] = [];
  const tasks: Task[] = [];
  const problems: string[] = [];
  for (const file of [...files].toSorted((left, right) =>
    `${KIND_DIRECTORY[left.kind]}/${left.filename}`.localeCompare(
      `${KIND_DIRECTORY[right.kind]}/${right.filename}`,
    ),
  )) {
    const parsed = parseItemFile(file.kind, file.filename, file.text, knownSkills);
    problems.push(...parsed.problems);
    if (parsed.item === undefined) continue;
    if (parsed.item.kind === "initiative") initiatives.push(parsed.item);
    else if (parsed.item.kind === "epic") epics.push(parsed.item);
    else tasks.push(parsed.item);
  }
  const board: Board = {
    initiatives: initiatives.toSorted((left, right) => left.id.localeCompare(right.id)),
    epics: epics.toSorted((left, right) => left.id.localeCompare(right.id)),
    tasks: tasks.toSorted((left, right) => left.id.localeCompare(right.id)),
  };
  problems.push(...validateBoard(board, knownSkills));
  return {
    board,
    problems: [...new Set(problems)].toSorted(),
    counts: {
      initiatives: board.initiatives.length,
      epics: board.epics.length,
      tasks: board.tasks.length,
    },
  };
};
