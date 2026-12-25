import { describe, expect, test } from "bun:test";
import { Effect, Schema } from "effect";
import { DESCRIPTION, SkillsInput, SkillsOutput, skillsTool } from "../../tools/definitions/skills";
import { toolContext } from "../tool-context";

const context = toolContext("ses_test");

const run = async (input: typeof SkillsInput.Type) => {
  const result = await Effect.runPromise(skillsTool().execute(input, context));
  if (result.output === undefined) throw new Error("expected output");
  return result.output;
};

describe("tools.spectre.skills schema boundary", () => {
  test("decodes inspect without action, search without action, and list with empty object", () => {
    const inspectDecoded = Schema.decodeUnknownOption(SkillsInput)({ id: "opencode-platform" });
    const searchDecoded = Schema.decodeUnknownOption(SkillsInput)({ query: "solidjs reactivity" });
    const listDecoded = Schema.decodeUnknownOption(SkillsInput)({ category: "playbook" });

    expect(inspectDecoded._tag).toBe("Some");
    expect(searchDecoded._tag).toBe("Some");
    expect(listDecoded._tag).toBe("Some");
    if (inspectDecoded._tag === "Some") expect("id" in inspectDecoded.value).toBe(true);
    if (searchDecoded._tag === "Some") expect("query" in searchDecoded.value).toBe(true);
    if (listDecoded._tag === "Some") expect("id" in listDecoded.value).toBe(false);

    expect(Schema.toJsonSchemaDocument(SkillsInput).schema).toBeDefined();
    expect(Schema.toJsonSchemaDocument(SkillsOutput).schema).toBeDefined();
  });

  test("refuses previewLines and limit outside the documented range", () => {
    const decode = (payload: unknown) => Schema.decodeUnknownOption(SkillsInput)(payload)._tag;

    expect(decode({ id: "tdd", previewLines: -1 })).toBe("None");
    expect(decode({ id: "tdd", previewLines: 81 })).toBe("None");
    expect(decode({ id: "tdd", previewLines: 24 })).toBe("Some");
    expect(decode({ id: "tdd", previewLines: 0 })).toBe("Some");
    expect(decode({ id: "tdd", previewLines: 80 })).toBe("Some");

    expect(decode({ query: "bug", limit: 0 })).toBe("None");
    expect(decode({ query: "bug", limit: 26 })).toBe("None");
    expect(decode({ query: "bug", limit: 1.5 })).toBe("None");
    expect(decode({ query: "bug", limit: 1 })).toBe("Some");
    expect(decode({ query: "bug", limit: 25 })).toBe("Some");
    expect(decode({ query: "bug" })).toBe("Some");
  });
});

describe("tools.spectre.skills description states its scope", () => {
  test("names the package skill definitions and disclaims the host live registry", () => {
    expect(DESCRIPTION).toContain(
      "This tool reports the package's skill definitions, not the host's live registry.",
    );
  });
});

describe("tools.spectre.skills execution", () => {
  test("default list returns all 60 pull-tier skills (32 playbooks + 28 domain) sorted alphabetically", async () => {
    const out = await run({});
    expect(out.status).toBe("listed");
    if (out.status !== "listed") return;

    expect(out.tier).toBe("pull");
    expect(out.count).toBe(60);
    expect(out.items[0]?.id).toBe("architect");
    expect(out.items.map((item) => item.tier).every((tier) => tier === "pull")).toBe(true);
  });

  test("filters list by pull category, push group, and enforces contradictory filters together", async () => {
    const stackOut = await run({ category: "stack" });
    expect(stackOut.status).toBe("listed");
    if (stackOut.status === "listed") {
      expect(stackOut.items.map((item) => item.id)).toEqual([
        "blood-best-practices",
        "effect-best-practices",
        "elysia-best-practices",
        "kind",
        "opencode-platform",
        "solidjs-best-practices",
        "typescript-best-practices",
      ]);
    }

    const playbooksOut = await run({ category: "playbook" });
    expect(playbooksOut.status).toBe("listed");
    if (playbooksOut.status === "listed") {
      expect(playbooksOut.tier).toBe("pull");
      expect(playbooksOut.count).toBe(32);
      expect(playbooksOut.items.some((item) => item.id === "worktree-cleanup")).toBe(true);
    }

    const leavesOut = await run({ group: "leaf" });
    expect(leavesOut.status).toBe("listed");
    if (leavesOut.status === "listed") {
      expect(leavesOut.tier).toBe("push");
      expect(leavesOut.count).toBe(33);
    }

    const contradictory = await run({ group: "leaf", category: "stack" });
    expect(contradictory.status).toBe("listed");
    if (contradictory.status === "listed") {
      expect(contradictory.count).toBe(0);
    }
  });

  test("ranks skills accurately, caps default limit at 5, and filters stop words", async () => {
    const prVisual = await run({
      query: "walk through pull request diff visually in a page",
    });
    expect(prVisual.status).toBe("matched");
    if (prVisual.status === "matched") {
      expect(prVisual.items[0]?.id).toBe("pr-canvas");
      expect(prVisual.items[0]?.category).toBe("visual");
      expect(prVisual.items.length).toBeLessThanOrEqual(5);
    }

    const stopWordQuery = await run({
      query: "do I write a failing test for this bug",
    });
    expect(stopWordQuery.status).toBe("matched");
    if (stopWordQuery.status === "matched") {
      expect(stopWordQuery.total).toBeLessThan(60);
      expect(stopWordQuery.items[0]?.id).toBe("tdd");
    }

    const exactHow = await run({ query: "how" });
    expect(exactHow.status).toBe("matched");
    if (exactHow.status === "matched") {
      expect(exactHow.items[0]?.id).toBe("how");
    }

    const bugPlaybook = await run({
      query: "reproduce a defect and isolate root cause",
      category: "playbook",
      limit: 3,
    });
    expect(bugPlaybook.status).toBe("matched");
    if (bugPlaybook.status === "matched") {
      expect(bugPlaybook.items[0]?.id).toBe("playbook-bug-fix");
      expect(bugPlaybook.items.every((item) => item.category === "playbook")).toBe(true);
    }
  });

  test("inspects headings, previews, and docs references without leaking plugin .ts files, and suggests typos", async () => {
    const router = await run({ id: "model-router", previewLines: 6 });
    expect(router.status).toBe("inspected");
    if (router.status === "inspected") {
      expect(router.tier).toBe("push");
      expect(router.group).toBe("leaf");
      expect(router.headings[0]).toBe("# model-router");
      expect(router.preview.split("\n").length).toBeLessThanOrEqual(6);
      expect(router.references).toContain("references/answer-shape.md");
      expect(router.loadWith).toBe('skill({ id: "model-router" })');
    }

    const effectSkill = await run({ id: "effect-best-practices", previewLines: 4 });
    expect(effectSkill.status).toBe("inspected");
    if (effectSkill.status === "inspected") {
      expect(effectSkill.references).toEqual([]);
    }

    const solidSkill = await run({ id: "solidjs-best-practices", previewLines: 4 });
    expect(solidSkill.status).toBe("inspected");
    if (solidSkill.status === "inspected") {
      expect(solidSkill.references.some((ref) => ref === "verified.ts")).toBe(false);
      expect(solidSkill.references.some((ref) => ref.startsWith("references/"))).toBe(true);
    }

    const missing = await run({ id: "solidjs-guide" });
    expect(missing.status).toBe("not-found");
    if (missing.status === "not-found") {
      expect(missing.suggestions).toContain("solidjs-best-practices");
    }

    const typo = await run({ id: "ripwir" });
    expect(typo.status).toBe("not-found");
    if (typo.status === "not-found") {
      expect(typo.suggestions).toContain("ripwire");
    }
  });
});

describe("optionalKey wire boundary", () => {
  test("input optionals: absent decodes and encodes, explicit undefined refuses both ways", () => {
    const search = { action: "search", query: "routing" };
    expect(Schema.decodeUnknownOption(SkillsInput)(search)._tag).toBe("Some");
    for (const field of ["tier", "group", "category", "limit", "action"]) {
      expect(Schema.decodeUnknownOption(SkillsInput)({ ...search, [field]: undefined })._tag).toBe(
        "None",
      );
    }
    const encoded = Schema.encodeSync(SkillsInput)(search as never) as Record<string, unknown>;
    for (const field of ["tier", "group", "category", "limit"]) {
      expect(field in encoded).toBe(false);
    }
    for (const field of ["tier", "group", "category", "limit", "action"]) {
      expect(() =>
        Schema.encodeSync(SkillsInput)({ ...search, [field]: undefined } as never),
      ).toThrow();
    }
    const inspect = { action: "inspect", id: "routing", previewLines: 0 };
    expect(Schema.decodeUnknownOption(SkillsInput)(inspect)._tag).toBe("Some");
    for (const field of ["previewLines", "action"]) {
      expect(Schema.decodeUnknownOption(SkillsInput)({ ...inspect, [field]: undefined })._tag).toBe(
        "None",
      );
      expect(() =>
        Schema.encodeSync(SkillsInput)({ ...inspect, [field]: undefined } as never),
      ).toThrow();
    }
    const list = { action: "list" };
    expect(Schema.decodeUnknownOption(SkillsInput)(list)._tag).toBe("Some");
    for (const field of [
      "id",
      "query",
      "previewLines",
      "limit",
      "tier",
      "group",
      "category",
      "action",
    ]) {
      expect(Schema.decodeUnknownOption(SkillsInput)({ ...list, [field]: undefined })._tag).toBe(
        "None",
      );
    }
    const encodedList = Schema.encodeSync(SkillsInput)(list as never) as Record<string, unknown>;
    for (const field of ["id", "query", "previewLines", "limit", "tier", "group", "category"]) {
      expect(field in encodedList).toBe(false);
    }
    expect(() => Schema.encodeSync(SkillsInput)({ ...list, id: undefined } as never)).toThrow();
  });

  test("a real search output encodes and lacks absent optional keys", async () => {
    const result = await Effect.runPromise(
      skillsTool().execute({ action: "search", query: "routing" } as never, context),
    );
    expect(result.output).toBeDefined();
    const encoded = Schema.encodeSync(SkillsOutput)(result.output as never) as unknown as {
      items: Array<Record<string, unknown>>;
    };
    const first = result.output?.status === "matched" ? result.output.items[0] : undefined;
    expect(first).toBeDefined();
    expect("group" in (encoded.items[0] ?? {})).toBe(first?.group !== undefined);
  });

  test("listed and inspected real outputs encode with absent-vs-present optional keys", async () => {
    const listedPull = await Effect.runPromise(
      skillsTool().execute({ action: "list" } as never, context),
    );
    expect(listedPull.output?.status).toBe("listed");
    const encodedPull = Schema.encodeSync(SkillsOutput)(listedPull.output as never) as unknown as {
      items: Array<Record<string, unknown>>;
    };
    expect(encodedPull.items.every((item) => "category" in item)).toBe(true);
    expect(encodedPull.items.every((item) => !("group" in item))).toBe(true);

    const listedPush = await Effect.runPromise(
      skillsTool().execute({ action: "list", group: "leaf" } as never, context),
    );
    const encodedPush = Schema.encodeSync(SkillsOutput)(listedPush.output as never) as unknown as {
      items: Array<Record<string, unknown>>;
    };
    expect(encodedPush.items.every((item) => "group" in item)).toBe(true);
    expect(encodedPush.items.every((item) => !("category" in item))).toBe(true);

    for (const listed of [listedPull.output, listedPush.output]) {
      if (listed?.status !== "listed") continue;
      const id = listed.items[0]?.id;
      if (id === undefined) continue;
      const inspected = await Effect.runPromise(
        skillsTool().execute({ action: "inspect", id } as never, context),
      );
      expect(inspected.output?.status).toBe("inspected");
      const encodedInspected = Schema.encodeSync(SkillsOutput)(
        inspected.output as never,
      ) as unknown as Record<string, unknown>;
      expect(
        Schema.decodeUnknownOption(SkillsOutput)({
          ...(inspected.output as object),
          group: undefined,
        })._tag,
      ).toBe("None");
      expect(encodedInspected.tier).toBeDefined();
    }
  });

  test("siblingReferences on a missing directory yields no references", async () => {
    const { siblingReferences } = await import("../../tools/definitions/skills/rank");
    const refs = await Effect.runPromise(
      siblingReferences({ path: "/nonexistent-spectre-probe/SKILL.md" } as never),
    );
    expect(refs).toEqual([]);
  });
});

describe("tools.spectre.skills route action", () => {
  test("decodes action route with task and keeps task distinct from search, inspect, and list", () => {
    const decode = (payload: unknown) => Schema.decodeUnknownOption(SkillsInput)(payload);
    const routed = decode({ action: "route", task: "fix the flaky test" });
    expect(routed._tag).toBe("Some");
    if (routed._tag === "Some") {
      expect("task" in routed.value).toBe(true);
      expect("query" in routed.value).toBe(false);
    }
    expect(decode({ task: "fix the flaky test" })._tag).toBe("Some");
    const searched = decode({ task: "fix the flaky test", query: "flaky" });
    expect(searched._tag).toBe("Some");
    if (searched._tag === "Some") expect("query" in searched.value).toBe(true);
    const inspected = decode({ id: "tdd", task: "fix flaky" });
    expect(inspected._tag).toBe("Some");
    if (inspected._tag === "Some") expect("id" in inspected.value).toBe(true);
    expect(decode({ action: "list", task: "fix flaky" })._tag).toBe("None");
  });

  test("refuses empty, oversized, and out-of-range route inputs", () => {
    const decode = (payload: unknown) => Schema.decodeUnknownOption(SkillsInput)(payload)._tag;
    expect(decode({ action: "route", task: "" })).toBe("None");
    expect(decode({ action: "route", task: "x".repeat(513) })).toBe("None");
    expect(decode({ action: "route", task: "x".repeat(512) })).toBe("Some");
    expect(decode({ action: "route", task: "x", limit: 0 })).toBe("None");
    expect(decode({ action: "route", task: "x", limit: 17 })).toBe("None");
    expect(decode({ action: "route", task: "x", limit: 1.5 })).toBe("None");
    expect(decode({ action: "route", task: "x", limit: 1 })).toBe("Some");
    expect(decode({ action: "route", task: "x", limit: 16 })).toBe("Some");
    expect(decode({ action: "route", task: "x", tier: "all" })).toBe("Some");
    expect(decode({ action: "route", task: "x", tier: "pull" })).toBe("Some");
    expect(decode({ action: "route", task: "x", group: "leaf" })).toBe("None");
  });

  test("returns compact routed rows with deterministic order and no full descriptions", async () => {
    const input = {
      action: "route",
      task: "walk through this pull request diff visually in a page",
    } as const;
    const first = await run(input);
    expect(first.status).toBe("routed");
    if (first.status !== "routed") return;
    expect(first.items[0]?.id).toBe("pr-canvas");
    expect(first.items.length).toBeLessThanOrEqual(6);
    expect("task" in first).toBe(false);
    expect(Array.isArray(first.related)).toBe(true);
    const row = first.items[0] as unknown as Record<string, unknown>;
    expect("description" in row).toBe(false);
    expect("bodyTokens" in row).toBe(false);
    expect(Object.keys(row).toSorted()).toEqual(["category", "id", "score", "summary", "tier"]);

    const second = await run(input);
    expect(second).toEqual(first);
  });

  test("returns an empty routed value for a task with no matching terms", async () => {
    const out = await run({ action: "route", task: "zzzzzzzz" });
    expect(out.status).toBe("routed");
    if (out.status !== "routed") return;
    expect(out.total).toBe(0);
    expect(out.items).toEqual([]);
    expect(out.related).toEqual([]);
  });

  test("route wire encoding omits absent optional fields and refuses explicit undefined", async () => {
    const route = { action: "route", task: "fix a bug with a failing test" };
    for (const field of ["tier", "category", "limit", "action"]) {
      expect(Schema.decodeUnknownOption(SkillsInput)({ ...route, [field]: undefined })._tag).toBe(
        "None",
      );
      expect(() =>
        Schema.encodeSync(SkillsInput)({ ...route, [field]: undefined } as never),
      ).toThrow();
    }
    const result = await Effect.runPromise(skillsTool().execute(route as never, context));
    expect(result.output?.status).toBe("routed");
    const encoded = Schema.encodeSync(SkillsOutput)(result.output as never) as unknown as {
      items: Array<Record<string, unknown>>;
      related: Array<Record<string, unknown>>;
    };
    for (const row of [...encoded.items, ...encoded.related]) {
      if (row.tier === "push") {
        expect("group" in row).toBe(true);
        expect("category" in row).toBe(false);
      } else if (row.tier === "pull") {
        expect("category" in row).toBe(true);
        expect("group" in row).toBe(false);
      } else {
        expect("group" in row).toBe(false);
        expect("category" in row).toBe(false);
      }
    }
  });
});
