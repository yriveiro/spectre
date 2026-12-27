import { describe, expect, test } from "bun:test";
import type { Plugin } from "@opencode/plugin/effect";
import { Effect } from "effect";
import { agentIds, update } from "#agents";

type Rule = { action: string; resource: string; effect: string };
type Agent = { id: string; permissions: Rule[] } & Record<string, unknown>;
type Evaluation = {
  sessionID: string;
  agent?: string;
  action: string;
  resources: string[];
  effect: string;
  message?: string;
};
type Hook = (event: Evaluation) => Effect.Effect<void>;

const HOME = Bun.env.HOME ?? Bun.env.USERPROFILE ?? "";
const ROOT = `${HOME}/.local/share/spectre`;
const BRAIN = ".spectre/brain/*";
const PROJECT = "/tmp/spectre-agent-guard";

/** Mirrors `Agent.State`'s editor at v2.1.1: `get(id) ?? fresh`, then the mutation runs. */
const harness = async () => {
  const agents = new Map<string, Agent>();
  agents.set("build", { id: "build", permissions: [] });
  const hooks = new Map<string, Hook>();
  const ctx = {
    agent: {
      transform: (callback: (editor: unknown) => void) =>
        Effect.sync(() => {
          callback({
            list: () => [...agents.values()],
            update: (id: string, mutate: (agent: Agent) => void) => {
              const agent = agents.get(id) ?? { id, permissions: [] };
              mutate(agent);
              agents.set(id, agent);
            },
          });
          return { dispose: Effect.void };
        }),
    },
    permission: {
      hook: (name: string, callback: Hook) =>
        Effect.sync(() => {
          hooks.set(name, callback);
          return { dispose: Effect.void };
        }),
    },
    location: { directory: PROJECT },
    session: {
      get: ({ sessionID }: { sessionID: string }) =>
        Effect.succeed({ id: sessionID, location: { directory: PROJECT } }),
    },
  } as unknown as Pick<Plugin.Context, "agent" | "permission" | "location" | "session">;

  await Effect.runPromise(Effect.scoped(update(ctx)));
  return { agents, hooks };
};

const register = async (): Promise<Map<string, Agent>> => (await harness()).agents;

const evaluate = async (hooks: Map<string, Hook>, event: Evaluation): Promise<Evaluation> => {
  const hook = hooks.get("evaluate");
  if (hook !== undefined) await Effect.runPromise(hook(event));
  return event;
};

/** `Wildcard.match`, the last-match-wins rule and the `deny > ask > allow` lattice at v2.5.1. */
const matches = (value: string, pattern: string): boolean =>
  new RegExp(
    `^${pattern
      .replace(/[.+^${}()|[\]\\]/g, "\\$&")
      .replace(/\*/g, ".*")
      .replace(/\?/g, ".")}$`,
    "s",
  ).test(value);

const evaluateRules = (rules: Rule[], action: string, resources: string[]): string => {
  const effects = resources.map(
    (resource) =>
      rules.findLast((rule) => matches(action, rule.action) && matches(resource, rule.resource))
        ?.effect ?? "ask",
  );
  if (effects.includes("deny")) return "deny";
  if (effects.includes("ask")) return "ask";
  return "allow";
};

const decide = async (
  hooks: Map<string, Hook>,
  agents: Map<string, Agent>,
  id: string,
  action: string,
  resource: string,
): Promise<Evaluation> => {
  const effect = evaluateRules(agents.get(id)?.permissions ?? [], action, [resource]);
  return evaluate(hooks, {
    sessionID: `ses_${id}`,
    agent: id,
    action,
    resources: [resource],
    effect,
  });
};

/** The rules a config-defined agent carries when no `agent` block in `opencode.json` narrows them. */
const defaultRules: Rule[] = [
  { action: "*", resource: "*", effect: "allow" },
  { action: "read", resource: "*.env", effect: "ask" },
  { action: "read", resource: "*.env.*", effect: "ask" },
  { action: "read", resource: "*.env.example", effect: "allow" },
];

const configured = (id: string): Agent => ({ id, permissions: [...defaultRules] });

describe("data root permissions", () => {
  test("every registered agent gets external_directory, read and edit on the data root", async () => {
    const agents = await register();
    for (const id of agentIds) {
      const rules = agents.get(id)?.permissions ?? [];
      expect(rules.slice(0, 3)).toEqual([
        { action: "external_directory", resource: `${ROOT}/*`, effect: "allow" },
        { action: "read", resource: `${ROOT}/*`, effect: "allow" },
        { action: "edit", resource: `${ROOT}/*`, effect: "allow" },
      ]);
    }
  });

  test("a host built-in agent gets the brain pair too", async () => {
    const agents = await register();
    const build = agents.get("build")?.permissions ?? [];
    expect(build.filter((rule) => rule.action === "edit" && rule.resource === BRAIN)).toEqual([
      { action: "edit", resource: BRAIN, effect: "deny" },
    ]);
    expect(build.filter((rule) => rule.action === "brain" && rule.resource === BRAIN)).toEqual([
      { action: "brain", resource: BRAIN, effect: "deny" },
    ]);
  });

  test("only mnemonic may write the brain, and the allow lands after the deny", async () => {
    const agents = await register();
    const brain = (id: string) =>
      (agents.get(id)?.permissions ?? []).filter(
        (rule) => rule.action === "edit" && rule.resource === BRAIN,
      );

    for (const id of agentIds.filter((one) => one !== "mnemonic"))
      expect(brain(id)).toEqual([{ action: "edit", resource: BRAIN, effect: "deny" }]);

    expect(brain("mnemonic")).toEqual([
      { action: "edit", resource: BRAIN, effect: "deny" },
      { action: "edit", resource: BRAIN, effect: "allow" },
    ]);

    // The matcher takes the last rule that matches, so an allow before the deny
    // would be dead. Order is the whole mechanism, not a formatting detail.
    for (const id of agentIds)
      expect(
        (agents.get(id)?.permissions ?? []).some(
          (rule) => rule.action === "edit" && rule.resource === BRAIN && rule.effect === "allow",
        ),
      ).toBe(id === "mnemonic");
  });

  test("the brain action gates the tool's writes, with the same order", async () => {
    const agents = await register();
    const brain = (id: string) =>
      (agents.get(id)?.permissions ?? []).filter(
        (rule) => rule.action === "brain" && rule.resource === BRAIN,
      );

    for (const id of agentIds.filter((one) => one !== "mnemonic"))
      expect(brain(id)).toEqual([{ action: "brain", resource: BRAIN, effect: "deny" }]);

    expect(brain("mnemonic")).toEqual([
      { action: "brain", resource: BRAIN, effect: "deny" },
      { action: "brain", resource: BRAIN, effect: "allow" },
    ]);
  });

  test("the brain glob is project-relative, because a project file's resource is too", async () => {
    const agents = await register();
    for (const id of agentIds)
      for (const rule of agents.get(id)?.permissions ?? [])
        if (rule.resource === BRAIN) expect(rule.resource).not.toMatch(/^\//);
  });

  test("a subagent gets them too, because it never inherits the parent's", async () => {
    const agents = await register();
    const subagent = agents.get("sicko");
    expect(subagent?.permissions.some((rule) => rule.resource.startsWith(ROOT))).toBe(true);

    const operator = agents.get("operator");
    expect(operator?.mode).toBe("subagent");
    expect(operator?.permissions.slice(0, 3)).toEqual([
      { action: "external_directory", resource: `${ROOT}/*`, effect: "allow" },
      { action: "read", resource: `${ROOT}/*`, effect: "allow" },
      { action: "edit", resource: `${ROOT}/*`, effect: "allow" },
    ]);
    expect(
      operator?.permissions.filter((rule) => rule.action === "edit" && rule.resource === BRAIN),
    ).toEqual([{ action: "edit", resource: BRAIN, effect: "deny" }]);
    expect(
      operator?.permissions.some(
        (rule) => rule.action === "edit" && rule.resource === BRAIN && rule.effect === "allow",
      ),
    ).toBe(false);

    const nocturna = agents.get("nocturna");
    expect(nocturna?.mode).toBe("subagent");
    expect(
      nocturna?.permissions.filter((rule) => rule.action === "edit" && rule.resource === BRAIN),
    ).toEqual([{ action: "edit", resource: BRAIN, effect: "deny" }]);
  });

  test("only nocturna and wraith may file issues while the issues tool stays visible, and every Spectre agent may start only Spectre agents", async () => {
    const agents = await register();
    for (const id of agentIds) {
      const rules = agents.get(id)?.permissions ?? [];
      expect(rules.filter((rule) => rule.action === "issues")).toEqual([]);
      expect(evaluateRules(rules, "issues", ["*"])).toBe("ask");
      const fileRules = rules.filter((rule) => rule.action === "issues-file");
      expect(fileRules.at(-1)).toEqual({
        action: "issues-file",
        resource: "*",
        effect: id === "nocturna" || id === "wraith" ? "allow" : "deny",
      });
      expect(evaluateRules(rules, "issues-file", ["*"])).toBe(
        id === "nocturna" || id === "wraith" ? "allow" : "deny",
      );
    }

    const builtIn = agents.get("build")?.permissions ?? [];
    expect(builtIn.filter((rule) => rule.action === "issues")).toEqual([]);
    expect(builtIn.filter((rule) => rule.action === "issues-file")).toEqual([
      { action: "issues-file", resource: "*", effect: "deny" },
    ]);

    const foreign = ["general", "build", "plan", "explore", "custom-agent"];
    for (const id of agentIds) {
      const rules = (agents.get(id)?.permissions ?? []).filter(
        (rule) => rule.action === "subagent",
      );
      const deny = rules.findIndex((rule) => rule.resource === "*" && rule.effect === "deny");
      expect(deny).toBeGreaterThanOrEqual(0);

      for (const target of agentIds) {
        const allow = rules.findIndex(
          (rule) => rule.resource === target && rule.effect === "allow",
        );
        expect(allow).toBeGreaterThan(deny);
      }

      // The host takes the last matching rule, so the ordering above is the
      // enforcement: any id without a later allow falls through to the deny.
      const lastMatch = (resource: string) =>
        rules.filter((rule) => rule.resource === "*" || rule.resource === resource).at(-1);
      for (const target of agentIds) expect(lastMatch(target)?.effect).toBe("allow");
      for (const target of foreign) expect(lastMatch(target)?.effect).toBe("deny");
    }
  });

  test("no rule names a home-relative path, which the config loader expands and a plugin does not", async () => {
    const agents = await register();
    for (const agent of agents.values())
      for (const rule of agent.permissions) expect(rule.resource).not.toContain("~");
  });

  test("bash is not ruled on, because its resource is shell text and no path pattern matches it", async () => {
    const agents = await register();
    for (const agent of agents.values())
      for (const rule of agent.permissions) expect(rule.action).not.toBe("bash");
  });

  test("the rule is a prefix of the resource OpenCode requests for a candidate directory", async () => {
    const agents = await register();
    // The exact string `FileAccess.resolve` builds: the resolved directory, then "/*".
    const requested = `${ROOT}/main/arenas/playbook-tools/seat-1/*`;
    const rules = agents.get("spectre")?.permissions ?? [];
    expect(rules.some((rule) => requested.startsWith(rule.resource.slice(0, -1)))).toBe(true);
  });
});

describe("config-defined agents", () => {
  test("an agent registered after the agent transform still cannot edit the brain", async () => {
    const { agents, hooks } = await harness();
    // A `post` transform registers a config-defined agent after `update` has run,
    // so the rules pushed onto `editor.list()` never reached it.
    const agent = configured("config-agent");
    agents.set(agent.id, agent);

    const event = await evaluate(hooks, {
      sessionID: "ses_config_edit",
      agent: agent.id,
      action: "edit",
      resources: [".spectre/brain/neuron.md"],
      effect: "allow",
    });

    expect(event.effect).toBe("deny");
    expect(hooks.has("evaluate")).toBe(true);
  });

  test("the same agent still cannot call the brain tool's writes", async () => {
    const { agents, hooks } = await harness();
    const agent = configured("config-brain-tool");
    agents.set(agent.id, agent);

    const event = await evaluate(hooks, {
      sessionID: "ses_config_brain",
      agent: agent.id,
      action: "brain",
      resources: [".spectre/brain/synapses.ndjson"],
      effect: "allow",
    });

    expect(event.effect).toBe("deny");
  });

  test("mnemonic keeps the effect it was granted", async () => {
    const { hooks } = await harness();

    const event = await evaluate(hooks, {
      sessionID: "ses_mnemonic",
      agent: "mnemonic",
      action: "edit",
      resources: [".spectre/brain/neuron.md"],
      effect: "allow",
    });

    expect(event.effect).toBe("allow");
  });

  test("an edit outside the brain keeps its effect", async () => {
    const { hooks } = await harness();

    const event = await evaluate(hooks, {
      sessionID: "ses_config_elsewhere",
      agent: "config-elsewhere",
      action: "edit",
      resources: ["src/index.ts"],
      effect: "allow",
    });

    expect(event.effect).toBe("allow");
  });

  test("a resource in the session's own directory is measured against that root", async () => {
    const { hooks } = await harness();

    const event = await evaluate(hooks, {
      sessionID: "ses_worktree",
      agent: "config-worktree",
      action: "edit",
      resources: [`${PROJECT}/.spectre/brain/neuron.md`],
      effect: "allow",
    });

    expect(event.effect).toBe("deny");
  });
});

describe("brain write contract", () => {
  const SYNAPSES = ".spectre/brain/synapses.ndjson";
  const readers = ["spectre", "spectre-lean", "operator", "sicko", "nocturna"];

  test("the registered rules deny the brain tool and a direct edit to every session", async () => {
    const { agents, hooks } = await harness();
    for (const id of readers) {
      expect(evaluateRules(agents.get(id)?.permissions ?? [], "brain", [SYNAPSES])).toBe("deny");
      expect(evaluateRules(agents.get(id)?.permissions ?? [], "edit", [SYNAPSES])).toBe("deny");
      expect((await decide(hooks, agents, id, "brain", SYNAPSES)).effect).toBe("deny");
      expect((await decide(hooks, agents, id, "edit", SYNAPSES)).effect).toBe("deny");
    }
  });

  test("the same registered rules allow mnemonic the brain tool and a direct edit", async () => {
    const { agents, hooks } = await harness();
    expect(evaluateRules(agents.get("mnemonic")?.permissions ?? [], "brain", [SYNAPSES])).toBe(
      "allow",
    );
    expect(evaluateRules(agents.get("mnemonic")?.permissions ?? [], "edit", [SYNAPSES])).toBe(
      "allow",
    );
    expect((await decide(hooks, agents, "mnemonic", "brain", SYNAPSES)).effect).toBe("allow");
    expect((await decide(hooks, agents, "mnemonic", "edit", SYNAPSES)).effect).toBe("allow");
  });
});
