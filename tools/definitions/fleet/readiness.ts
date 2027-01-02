import type { Board, BoardItem } from "./board";
import { type EffectiveQuality, effectiveQuality, type QualitySource } from "./quality";

export type ReadinessRow = {
  readonly id: string;
  readonly kind: "initiative" | "epic" | "task";
  readonly state: BoardItem["state"];
  readonly ready: boolean;
  readonly reasons: ReadonlyArray<string>;
};

const source = (
  level: QualitySource["level"],
  item: string,
  entries: QualitySource["entries"],
): QualitySource => ({ level, item, entries });

const qualitySources = (
  board: Board,
  item: BoardItem,
): { sources: QualitySource[]; missing: string[] } => {
  const missing: string[] = [];
  if (item.kind === "initiative") {
    return { sources: [source("initiative", item.id, item.quality)], missing };
  }
  if (item.kind === "epic") {
    const initiative = board.initiatives.find((one) => one.id === item.initiative);
    if (initiative === undefined) missing.push(`missing-ancestor: initiative ${item.initiative}`);
    const sources = [
      ...(initiative === undefined
        ? []
        : [source("initiative", initiative.id, initiative.quality)]),
      source("epic", item.id, item.quality),
    ];
    return { sources, missing };
  }
  const epic = board.epics.find((one) => one.id === item.epic);
  const initiative =
    epic === undefined ? undefined : board.initiatives.find((one) => one.id === epic.initiative);
  if (epic === undefined) missing.push(`missing-ancestor: epic ${item.epic}`);
  if (epic !== undefined && initiative === undefined) {
    missing.push(`missing-ancestor: initiative ${epic.initiative}`);
  }
  const sources = [
    ...(initiative === undefined ? [] : [source("initiative", initiative.id, initiative.quality)]),
    ...(epic === undefined ? [] : [source("epic", epic.id, epic.quality)]),
    source("task", item.id, item.quality),
  ];
  return { sources, missing };
};

export const effectiveQualityOf = (
  board: Board,
  item: BoardItem,
  knownSkills: ReadonlySet<string>,
): EffectiveQuality => {
  const { sources, missing } = qualitySources(board, item);
  const computed = effectiveQuality(sources, knownSkills);
  return { ...computed, problems: [...missing, ...computed.problems].toSorted() };
};

export const computeReadiness = (
  item: BoardItem,
  board: Board,
  knownSkills: ReadonlySet<string>,
): { readonly ready: boolean; readonly reasons: ReadonlyArray<string> } => {
  const reasons: string[] = [];
  if (item.state !== "open") reasons.push(`state: ${item.state}`);

  const sameKind: ReadonlyArray<BoardItem> =
    item.kind === "initiative"
      ? board.initiatives
      : item.kind === "epic"
        ? board.epics
        : board.tasks;
  for (const depId of [...item.dependsOn].toSorted()) {
    const dep = sameKind.find((one) => one.id === depId);
    if (dep === undefined) reasons.push(`dependency missing: ${depId}`);
    else if (dep.state !== "done") reasons.push(`dependency not done: ${depId} (${dep.state})`);
  }

  const quality = effectiveQualityOf(board, item, knownSkills);
  for (const problem of quality.problems) reasons.push(`quality: ${problem}`);

  if (item.kind === "epic") {
    const initiative = board.initiatives.find((one) => one.id === item.initiative);
    if (initiative?.state === "cancelled") reasons.push(`ancestor cancelled: ${initiative.id}`);
  }
  if (item.kind === "task") {
    const epic = board.epics.find((one) => one.id === item.epic);
    if (epic?.state === "cancelled") reasons.push(`ancestor cancelled: ${epic.id}`);
    const initiative =
      epic === undefined ? undefined : board.initiatives.find((one) => one.id === epic.initiative);
    if (initiative?.state === "cancelled") reasons.push(`ancestor cancelled: ${initiative.id}`);
  }
  return { ready: reasons.length === 0, reasons };
};

export const readinessRows = (board: Board, knownSkills: ReadonlySet<string>): ReadinessRow[] => {
  const rows: ReadinessRow[] = [];
  for (const item of [...board.initiatives].toSorted((left, right) =>
    left.id.localeCompare(right.id),
  )) {
    rows.push({
      id: item.id,
      kind: "initiative",
      state: item.state,
      ...computeReadiness(item, board, knownSkills),
    });
  }
  for (const item of [...board.epics].toSorted((left, right) => left.id.localeCompare(right.id))) {
    rows.push({
      id: item.id,
      kind: "epic",
      state: item.state,
      ...computeReadiness(item, board, knownSkills),
    });
  }
  for (const item of [...board.tasks].toSorted((left, right) => left.id.localeCompare(right.id))) {
    rows.push({
      id: item.id,
      kind: "task",
      state: item.state,
      ...computeReadiness(item, board, knownSkills),
    });
  }
  return rows;
};
