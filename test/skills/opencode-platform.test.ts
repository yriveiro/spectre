import { describe, expect, test } from "bun:test";

const SKILL = "skills/definitions/opencode-platform";
const references = [
  "api.md",
  "context.md",
  "editors.md",
  "hooks.md",
  "lookup-table.md",
  "plugin-shape.md",
  "tools.md",
  "tui.md",
];

describe("opencode-platform skill references", () => {
  test("SKILL.md carries the core contract and the lazy reference map", async () => {
    const body = await Bun.file(`${SKILL}/SKILL.md`).text();
    expect(body).toContain("Plugin.define({ id, effect })");
    expect(body).toContain("## The rules that bite");
    for (const reference of references) {
      expect(body).toContain(`references/${reference}`);
    }
  });

  test("every reference named in the body exists and carries detail", async () => {
    for (const reference of references) {
      const text = await Bun.file(`${SKILL}/references/${reference}`).text();
      expect(text.length).toBeGreaterThan(200);
    }
  });

  test("the references folder has no page the body does not name", async () => {
    const shipped = [...new Bun.Glob("*.md").scanSync(`${SKILL}/references`)].toSorted();
    expect(shipped).toEqual(references.toSorted());
  });

  test("detail tables live in references, not in SKILL.md", async () => {
    const body = await Bun.file(`${SKILL}/SKILL.md`).text();
    expect(body).not.toContain("| `app` | `ctx.app.version`");
    expect(body).not.toContain("| Hook | When it runs | What it may change |");
  });
});
