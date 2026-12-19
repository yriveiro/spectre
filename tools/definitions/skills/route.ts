import type { LoadedSkill, PullCategory, PushGroup } from "../../../skills/definitions";
import { rankSkills, summaryOf } from "./rank";

export type RouteTier = "push" | "hub" | "pull" | "all";

export type RouteRow = {
  readonly id: string;
  readonly tier: "push" | "hub" | "pull";
  readonly group?: PushGroup;
  readonly category?: PullCategory;
  readonly score: number;
  readonly summary: string;
};

export type RelatedRow = {
  readonly id: string;
  readonly via: string;
  readonly tier: "push" | "hub" | "pull";
  readonly group?: PushGroup;
  readonly category?: PullCategory;
  readonly summary: string;
};

export type RouteDecision = {
  readonly total: number;
  readonly items: ReadonlyArray<RouteRow>;
  readonly related: ReadonlyArray<RelatedRow>;
};

export const ROUTE_DEFAULT_LIMIT = 6;
export const ROUTE_RELATED_LIMIT = 3;

export const taxonomyFields = (skill: LoadedSkill) => {
  if (skill.catalog.tier === "push") return { tier: "push" as const, group: skill.catalog.group };
  if (skill.catalog.tier === "pull")
    return { tier: "pull" as const, category: skill.catalog.category };
  return { tier: "hub" as const };
};

const BACKTICKED_ID = /`([a-z][a-z0-9]*(?:-[a-z0-9]+)*)`/g;
const ID_BOUNDARY = (id: string) => {
  const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![A-Za-z0-9_-])${escaped}(?![A-Za-z0-9_-])`, "g");
};

const refsIn = (text: string, known: ReadonlySet<string>, self: string): ReadonlyArray<string> => {
  const found: Array<{ readonly at: number; readonly id: string }> = [];
  for (const match of text.matchAll(BACKTICKED_ID)) {
    const id = match[1];
    if (id !== undefined && id !== self && known.has(id)) {
      found.push({ at: match.index ?? 0, id });
    }
  }
  for (const id of known) {
    if (id === self || !id.includes("-")) continue;
    for (const match of text.matchAll(ID_BOUNDARY(id))) {
      if (match.index === undefined) continue;
      const before = text[match.index - 1];
      const after = text[match.index + id.length];
      if (before === "`" && after === "`") continue;
      found.push({ at: match.index, id });
    }
  }
  found.sort((left, right) => left.at - right.at || left.id.localeCompare(right.id));
  return [...new Set(found.map((one) => one.id))];
};

export const linksOf = (
  skill: LoadedSkill,
  knownIds: ReadonlyArray<string>,
): ReadonlyArray<string> => {
  const known = new Set(knownIds);
  const ids = [
    ...refsIn(skill.description, known, skill.id),
    ...refsIn(skill.content, known, skill.id),
  ];
  return [...new Set(ids)];
};

export const routeSkills = (
  skills: ReadonlyArray<LoadedSkill>,
  input: {
    readonly task: string;
    readonly tier?: RouteTier | undefined;
    readonly category?: PullCategory | undefined;
    readonly limit: number;
  },
): RouteDecision => {
  const tier = input.tier === undefined || input.tier === "all" ? undefined : input.tier;
  const ranked = rankSkills(skills, {
    query: input.task,
    tier,
    category: input.category,
    limit: input.limit,
  });
  const items: Array<RouteRow> = ranked.hits.map(({ skill, score }) => ({
    id: skill.id,
    ...taxonomyFields(skill),
    score,
    summary: summaryOf(skill),
  }));
  const itemIds = new Set(items.map((item) => item.id));
  const byId = new Map(skills.map((skill) => [skill.id as string, skill]));
  const knownIds = [...byId.keys()];
  const related: Array<RelatedRow> = [];
  const seen = new Set<string>();
  for (const item of items.slice(0, 2)) {
    const source = byId.get(item.id);
    if (source === undefined) continue;
    for (const linkedId of linksOf(source, knownIds)) {
      if (related.length >= ROUTE_RELATED_LIMIT) break;
      if (itemIds.has(linkedId) || seen.has(linkedId)) continue;
      const linked = byId.get(linkedId);
      if (linked === undefined) continue;
      seen.add(linkedId);
      related.push({
        id: linked.id,
        via: item.id,
        ...taxonomyFields(linked),
        summary: summaryOf(linked),
      });
    }
    if (related.length >= ROUTE_RELATED_LIMIT) break;
  }
  return { total: ranked.total, items, related };
};
