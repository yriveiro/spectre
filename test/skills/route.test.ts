import { describe, expect, test } from "bun:test";
import { Effect } from "effect";
import { blind, rows } from "../../eval/fixture";
import { catalogTokens } from "../../skills/catalog";
import { load } from "../../skills/definitions";
import {
  linksOf,
  ROUTE_DEFAULT_LIMIT,
  ROUTE_RELATED_LIMIT,
  routeSkills,
} from "../../tools/definitions/skills";

const rowLabels = (label: string, known: ReadonlySet<string>): ReadonlyArray<string> =>
  label
    .split(",")
    .map((one) => one.trim())
    .filter((one) => one !== "" && one !== "none" && known.has(one));

describe("routeSkills", () => {
  test("returns compact deterministic rows and a clean empty value", async () => {
    const skills = await Effect.runPromise(load());
    const task = "walk through this pull request diff visually in a page";
    const first = routeSkills(skills, { task, limit: ROUTE_DEFAULT_LIMIT });
    expect(first.items[0]?.id).toBe("pr-canvas");
    expect(first.items.length).toBeLessThanOrEqual(ROUTE_DEFAULT_LIMIT);
    expect(first.items.every((item) => "summary" in item && "score" in item)).toBe(true);
    expect(
      first.items.every(
        (item) => !("description" in item) && !("bodyTokens" in item) && !("content" in item),
      ),
    ).toBe(true);

    const second = routeSkills(skills, { task, limit: ROUTE_DEFAULT_LIMIT });
    expect(second).toEqual(first);

    const empty = routeSkills(skills, { task: "zzzzzzzz", limit: ROUTE_DEFAULT_LIMIT });
    expect(empty).toEqual({ total: 0, items: [], related: [] });
  });

  test("keeps related hints bounded, excludes items and self, and gives no score", async () => {
    const skills = await Effect.runPromise(load());
    const known = new Set(skills.map((skill) => skill.id as string));
    const decision = routeSkills(skills, { task: "write an elysia api route", limit: 10 });
    const itemIds = new Set(decision.items.map((item) => item.id));

    expect(decision.related.length).toBeGreaterThan(0);
    expect(decision.related.length).toBeLessThanOrEqual(ROUTE_RELATED_LIMIT);
    for (const related of decision.related) {
      expect(known.has(related.id)).toBe(true);
      expect(itemIds.has(related.id)).toBe(false);
      expect(related.id).not.toBe(related.via);
      expect(itemIds.has(related.via)).toBe(true);
      expect("score" in related).toBe(false);
      expect("description" in related).toBe(false);
    }
    expect(new Set(decision.related.map((related) => related.id)).size).toBe(
      decision.related.length,
    );
  });

  test("linksOf returns only known, distinct, non-self backticked and hyphenated references", async () => {
    const skills = await Effect.runPromise(load());
    const knownIds = skills.map((skill) => skill.id as string);
    const known = new Set(knownIds);
    const bugFix = skills.find((skill) => skill.id === "playbook-bug-fix");
    if (bugFix === undefined) throw new Error("expected playbook-bug-fix");

    const links = linksOf(bugFix, knownIds);
    expect(links).toContain("tdd");
    expect(links).not.toContain("playbook-bug-fix");
    expect(new Set(links).size).toBe(links.length);
    expect(links.every((id) => known.has(id))).toBe(true);
  });

  test("default route output stays within 500 tokens for every accepted task", async () => {
    const skills = await Effect.runPromise(load());
    const tasks = [
      ...rows.map((row) => row.prompt),
      "bug fix ".repeat(64).slice(0, 512),
      "playbook ".repeat(64).slice(0, 512),
      "the ".repeat(128).slice(0, 512),
    ];
    const largest = tasks.reduce((max, task) => {
      const decision = routeSkills(skills, { task, limit: ROUTE_DEFAULT_LIMIT });
      const tokens = catalogTokens(JSON.stringify({ status: "routed", ...decision }));
      return Math.max(max, tokens);
    }, 0);

    expect(largest).toBeLessThanOrEqual(500);
  });

  test("route top-10 recall clears the held-out and blind floors", async () => {
    const skills = await Effect.runPromise(load());
    const known = new Set(skills.map((skill) => skill.id as string));
    const recall = (input: ReadonlyArray<{ readonly prompt: string; readonly label: string }>) => {
      let judged = 0;
      let recalled = 0;
      for (const row of input) {
        const labels = rowLabels(row.label, known);
        if (labels.length === 0) continue;
        judged += 1;
        const decision = routeSkills(skills, { task: row.prompt, limit: 10 });
        if (decision.items.some((item) => labels.includes(item.id))) recalled += 1;
      }
      return judged === 0 ? 0 : recalled / judged;
    };

    expect(recall(rows)).toBeGreaterThanOrEqual(0.9);
    expect(recall(blind)).toBeGreaterThanOrEqual(0.65);
  });
});
