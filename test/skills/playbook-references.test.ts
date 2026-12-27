import { describe, expect, test } from "bun:test";

const SKILL = "skills/definitions/playbook";

describe("playbook hub references", () => {
  test("SKILL.md names the automation wake contract", async () => {
    const body = await Bun.file(`${SKILL}/SKILL.md`).text();
    expect(body).toContain("references/automations.md");
    expect(body).toContain("The shared wake rules live in `references/automations.md`.");
  });

  test("the references folder has only pages the body names", async () => {
    const body = await Bun.file(`${SKILL}/SKILL.md`).text();
    const shipped = [...new Bun.Glob("*.md").scanSync(`${SKILL}/references`)].toSorted();
    expect(shipped).toEqual(["automations.md"]);
    for (const name of shipped) {
      expect(body).toContain(`references/${name}`);
    }
  });

  test("the wake contract carries the shared rules and no semicolons", async () => {
    const text = await Bun.file(`${SKILL}/references/automations.md`).text();
    expect(text).toContain("The automation is the cadence, not the runner.");
    expect(text).toContain("Make a prompt stand alone.");
    expect(text).toContain("Bound every automation.");
    expect(text).not.toContain(";");
  });
});
