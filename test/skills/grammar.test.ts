import { describe, expect, test } from "bun:test";

const SKILL = "skills/definitions/grammar";
const references = ["meaning.md", "sentences.md", "structure.md", "words.md"];

describe("grammar skill references", () => {
  test("SKILL.md carries the linter rules and the lazy reference map", async () => {
    const body = await Bun.file(`${SKILL}/SKILL.md`).text();
    expect(body).toContain("tools.spectre.prose");
    expect(body).toContain("marketing-adjective");
    for (const reference of references) {
      expect(body).toContain(`references/${reference}`);
    }
  });

  test("every reference named in the body exists and carries detail", async () => {
    for (const reference of references) {
      const text = await Bun.file(`${SKILL}/references/${reference}`).text();
      expect(text.length).toBeGreaterThan(400);
    }
  });

  test("the references folder has no page the body does not name", async () => {
    const shipped = [...new Bun.Glob("*.md").scanSync(`${SKILL}/references`)].toSorted();
    expect(shipped).toEqual(references.toSorted());
  });

  test("the in-depth rule sections live in references, not in SKILL.md", async () => {
    const body = await Bun.file(`${SKILL}/SKILL.md`).text();
    expect(body).not.toContain("## No phrasal verbs");
    expect(body).not.toContain("## Lists for sequences");
  });
});
