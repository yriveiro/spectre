import { describe, expect, test } from "bun:test";

const AUDIT = ["playbook-orchestrate", "playbook-autopilot-full", "playbook-autopilot-stack"];

describe("audit tick automations", () => {
  for (const name of AUDIT) {
    test(`${name} gates the audit tick with code and a state cursor`, async () => {
      const body = await Bun.file(`skills/definitions/${name}/SKILL.md`).text();
      expect(body).toContain('type: "code"');
      expect(body).toContain("input.state");
      expect(body).toContain("send: { prompt:");
      expect(body).not.toContain('type: "prompt"');
      expect(body).toContain("expires:");
    });
  }
});
