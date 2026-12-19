import { describe, expect, test } from "bun:test";

const ROOT = `${import.meta.dir}/../..`;

describe("the temporary FOR_AGENTS notes stay deleted", () => {
  test("tool schema rules live in docs/features/tools-system.md and skill rules live in playbook-authoring-a-skill", async () => {
    expect(await Bun.file(`${ROOT}/tools/FOR_AGENTS.md`).exists()).toBe(false);
    expect(await Bun.file(`${ROOT}/skills/FOR_AGENTS.md`).exists()).toBe(false);
    expect(await Bun.file(`${ROOT}/docs/features/tools-system.md`).exists()).toBe(true);
    expect(
      await Bun.file(`${ROOT}/skills/definitions/playbook-authoring-a-skill/SKILL.md`).exists(),
    ).toBe(true);
  });
});
