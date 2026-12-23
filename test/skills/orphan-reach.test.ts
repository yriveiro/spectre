import { describe, expect, test } from "bun:test";
import { Effect } from "effect";
import { rows } from "../../eval/fixture";
import { type LoadedSkill, load } from "../../skills/definitions";
import { linksOf, routeSkills } from "../../tools/definitions/skills";

const summaryOfSkill = (skill: LoadedSkill): string =>
  skill.catalog.tier === "push" ? skill.catalog.trigger : skill.catalog.summary;

const rowLabels = (label: string, known: ReadonlySet<string>): ReadonlyArray<string> =>
  label
    .split(",")
    .map((one) => one.trim())
    .filter((one) => one !== "" && one !== "none" && known.has(one));

const ZERO_INBOUND = [
  "automate-me",
  "blood-best-practices",
  "bro",
  "elysia-best-practices",
  "opencode-platform",
  "playbook-authoring-a-skill",
  "playbook-brain",
  "playbook-branch-sync",
  "playbook-design-study",
  "playbook-issue-triage",
  "playbook-refactoring",
  "playbook-session-pickup",
  "playbook-visual-parity",
  "refine-prompt",
  "solidjs-best-practices",
];

describe("skill route reachability", () => {
  test("every skill ranks first on its own summary or trigger", async () => {
    const skills = await Effect.runPromise(load());
    const failures: Array<string> = [];
    for (const skill of skills) {
      const decision = routeSkills(skills, { task: summaryOfSkill(skill), limit: 10 });
      if (decision.items[0]?.id !== skill.id) {
        failures.push(`${skill.id}: ${decision.items[0]?.id ?? "none"}`);
      }
    }
    expect(failures).toEqual([]);
  });

  test("every pull skill ranks first on its own description", async () => {
    const skills = await Effect.runPromise(load());
    const failures: Array<string> = [];
    for (const skill of skills) {
      if (skill.catalog.tier !== "pull") continue;
      const decision = routeSkills(skills, { task: skill.description, limit: 10 });
      if (decision.items[0]?.id !== skill.id) {
        failures.push(`${skill.id}: ${decision.items[0]?.id ?? "none"}`);
      }
    }
    expect(failures).toEqual([]);
  });

  test("every skill is reachable from a push trigger, a hub name, or a judged route row", async () => {
    const skills = await Effect.runPromise(load());
    const known = new Set(skills.map((skill) => skill.id as string));
    const routed = rows
      .filter((row) => rowLabels(row.label, known).length > 0)
      .map((row) => ({
        labels: rowLabels(row.label, known),
        route: routeSkills(skills, { task: row.prompt, limit: 10 }),
      }));
    const reachable = new Set<string>();
    for (const skill of skills) {
      if (skill.catalog.tier === "push" || skill.catalog.tier === "hub") {
        reachable.add(skill.id);
        continue;
      }
      if (
        routed.some(
          ({ labels, route }) =>
            labels.includes(skill.id) && route.items.some((item) => item.id === skill.id),
        )
      ) {
        reachable.add(skill.id);
      }
    }
    const missing = skills.map((skill) => skill.id).filter((id) => !reachable.has(id));
    expect(missing).toEqual([]);
  });

  test("zero-inbound skills keep an explicit review snapshot and still route themselves", async () => {
    const skills = await Effect.runPromise(load());
    const knownIds = skills.map((skill) => skill.id as string);
    const inbound = new Map<string, number>(knownIds.map((id) => [id, 0]));
    for (const skill of skills) {
      for (const target of linksOf(skill, knownIds))
        inbound.set(target, (inbound.get(target) ?? 0) + 1);
    }
    const zeroInbound = knownIds.filter((id) => (inbound.get(id) ?? 0) === 0).toSorted();
    expect(zeroInbound).toEqual(ZERO_INBOUND);

    for (const id of zeroInbound) {
      const skill = skills.find((one) => one.id === id);
      if (skill === undefined) throw new Error(`missing skill ${id}`);
      const decision = routeSkills(skills, { task: summaryOfSkill(skill), limit: 10 });
      expect({ id, top: decision.items[0]?.id }).toEqual({ id, top: id });
    }
  });
});
