import { describe, expect, test } from "bun:test";

const ROUTER = "skills/definitions/model-router/SKILL.md";
const SUBAGENT_CALL = "skills/definitions/model-router/references/subagent-call.md";
const REFACTOR_PLAYBOOK = "skills/definitions/playbook-refactoring/SKILL.md";

const flat = (text: string): string => text.replace(/\s+/g, " ");

describe("refactor routing contract", () => {
  test("model-router sends restructures to refactor and keeps worker generic", async () => {
    const body = flat(await Bun.file(ROUTER).text());
    expect(body).toContain(
      "`worker`: generic execution that is not mechanical, search, or a refactor",
    );
    expect(body).toContain("A refactor is not operator work");
    expect(body).toContain('routing({ profile: "refactor" })');
    expect(body).toContain("spawn `agent: profile.agent` (`spectre`)");
    expect(body).toContain("Never name `worker` for a refactor");
  });

  test("subagent-call reference says refactor spawns spectre", async () => {
    const body = flat(await Bun.file(SUBAGENT_CALL).text());
    expect(body).toContain("A refactor is never an operator brief");
    expect(body).toContain("`refactor` spawns `spectre`");
  });

  test("playbook-refactoring routes through the refactor profile and spectre agent", async () => {
    const body = flat(await Bun.file(REFACTOR_PLAYBOOK).text());
    expect(body).toContain('tools.spectre.routing({ profile: "refactor" })');
    expect(body).toContain('tools.spectre.routing({ task: "<the refactor brief>" })');
    expect(body).not.toContain("tools.spectre.routing({})");
    expect(body).toContain("agent: profile.agent");
    expect(body).toContain("model: profile.model.ref");
    expect(body).toContain("Never name `worker` for it");
  });
});
