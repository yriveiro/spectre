import { describe, expect, test } from "bun:test";

const FILES = [
  "skills/definitions/playbook-babysit/SKILL.md",
  "skills/definitions/playbook-autonomous-run/SKILL.md",
  "commands/definitions/babysit/prompt.md",
];

describe("automation waiters keep a state cursor", () => {
  for (const file of FILES) {
    test(file, async () => {
      const text = await Bun.file(file).text();
      expect(text).toContain("const state = out.output.stack;");
      expect(text).toContain("return { state, done: true");
      expect(text).toContain("automation.state");
    });
  }
});
