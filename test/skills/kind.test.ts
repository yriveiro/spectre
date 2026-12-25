import { describe, expect, test } from "bun:test";

const SKILL = "skills/definitions/kind";

const references = ["CONFIGS.md", "WORKFLOWS.md"];

describe("kind ships the body it promises", () => {
  test("SKILL.md carries the safety rules and the lazy reference map", async () => {
    const body = await Bun.file(`${SKILL}/SKILL.md`).text();
    expect(body).toContain("## Safety rules");
    expect(body).toContain("prompt-injection");
    expect(body).toContain("`--name`");
    expect(body).toContain("`127.0.0.1`");
    expect(body).toContain("## References");
    expect(body).toContain("Read a reference only when its row matches the task.");
    expect(body).toContain("references/CONFIGS.md");
    expect(body).toContain("references/WORKFLOWS.md");
  });

  test("every reference named in SKILL.md exists and carries detail", async () => {
    const body = await Bun.file(`${SKILL}/SKILL.md`).text();
    for (const reference of references) {
      expect(body).toContain(`references/${reference}`);
      const file = Bun.file(`${SKILL}/references/${reference}`);
      expect(await file.exists()).toBe(true);
      expect((await file.text()).length).toBeGreaterThan(1000);
    }
  });

  test("the references folder has no page the body does not name", () => {
    const shipped = [...new Bun.Glob("*.md").scanSync(`${SKILL}/references`)].toSorted();
    expect(shipped).toEqual(references.toSorted());
  });

  test("the config reference keeps the upstream patterns and hardens the risky ones", async () => {
    const configs = await Bun.file(`${SKILL}/references/CONFIGS.md`).text();
    expect(configs).toContain("kind: Cluster");
    expect(configs).toContain("apiVersion: kind.x-k8s.io/v1alpha4");
    expect(configs).toContain("extraPortMappings");
    expect(configs).toContain('listenAddress: "127.0.0.1"');
    expect(configs).toContain("disableDefaultCNI");
    expect(configs).toContain("ipFamily: dual");
    expect(configs).toContain("runtimeConfig");
    expect(configs).toContain("readOnly: true");
    expect(configs).toContain("containerdConfigPatches");
    expect(configs).not.toContain('listenAddress: "0.0.0.0"');
    expect(configs).not.toContain("readOnly: false");
  });

  test("the kind skill loads playbook-kind-cluster through the skill tool", async () => {
    const body = await Bun.file(`${SKILL}/SKILL.md`).text();
    expect(body).toContain('skill({ id: "playbook-kind-cluster" })');
    expect(body).not.toContain("@playbook-kind-cluster");
    const playbook = await Bun.file("skills/definitions/playbook-kind-cluster/SKILL.md").text();
    expect(playbook).toContain('skill({ id: "kind" })');
    expect(playbook).toContain("## Phase E: Delete the cluster and report");
  });

  test("the skill depends on the kind CLI and carries no MCP server tools", async () => {
    const files = [
      `${SKILL}/SKILL.md`,
      ...references.map((reference) => `${SKILL}/references/${reference}`),
    ];
    for (const file of files) {
      const text = await Bun.file(file).text();
      expect(text).not.toContain("kubectl-mcp-server");
      expect(text).not.toContain("MCP-TOOLS");
      expect(text.match(/\bkind_[a-z_]+/g) ?? []).toEqual([]);
    }
  });
});
