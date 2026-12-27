import { describe, expect, test } from "bun:test";

describe("automation event trigger fallback", () => {
  test("playbook-autonomous-run prefers an MCP event trigger and keeps the timer", async () => {
    const body = await Bun.file("skills/definitions/playbook-autonomous-run/SKILL.md").text();
    expect(body).toContain(
      'trigger: { type: "event", server: "<mcp-server>", event: "<event-name>" }',
    );
    expect(body).toContain("Keep the one-minute timer as the fallback");
  });

  test("playbook-babysit names the event trigger for advertised check events", async () => {
    const body = await Bun.file("skills/definitions/playbook-babysit/SKILL.md").text();
    expect(body).toContain("`event` trigger when an MCP server advertises check events");
    expect(body).toContain("one-minute check");
  });

  test("/babysit keeps the event trigger and the fallback", async () => {
    const body = await Bun.file("commands/definitions/babysit/prompt.md").text();
    expect(body).toContain('trigger: { type: "event", server, event }');
    expect(body).toContain("one-minute timer");
  });
});
