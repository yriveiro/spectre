import { describe, expect, test } from "bun:test";

describe("opt-in automation recipes", () => {
  test("worktree-cleanup gates its weekly check with code", async () => {
    const body = await Bun.file("skills/definitions/worktree-cleanup/SKILL.md").text();
    expect(body).toContain("## Opt-in recurring check");
    expect(body).toContain("tools.spectre.worktrees({})");
    expect(body).toContain('type: "code"');
    expect(body).toContain("send: { prompt:");
    expect(body).toContain('expires: "in 30 days"');
  });

  test("playbook-nocturna-issues gates its weekly audit with code", async () => {
    const body = await Bun.file("skills/definitions/playbook-nocturna-issues/SKILL.md").text();
    expect(body).toContain("## Opt-in weekly audit");
    expect(body).toContain('tools.spectre.nocturna({ action: "collect"');
    expect(body).toContain('type: "code"');
    expect(body).toContain("send: { prompt:");
  });

  test("playbook-dependency-update offers an expiring prompt watch", async () => {
    const body = await Bun.file("skills/definitions/playbook-dependency-update/SKILL.md").text();
    expect(body).toContain("## Opt-in release watch");
    expect(body).toContain('type: "prompt"');
    expect(body).toContain('expires: "in 30 days"');
  });
});
