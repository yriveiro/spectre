import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { AbsolutePath } from "@opencode/schema";
import {
  catalogue,
  clampModelEffort,
  type Draft,
  directoryOf,
  effortDots,
  read,
  resolve,
  resolveEffectiveDraft,
  save,
  sessionDefaultDraft,
} from "../../tui/routing/data";

const scratch = () => join(Bun.env.TMPDIR ?? "/tmp", `spectre-tui-data-${crypto.randomUUID()}`);

const row = (input: {
  id: string;
  family: string;
  name: string;
  rungs: string[];
  cost: [number, number];
  enabled?: boolean;
  status?: string;
  tools?: boolean;
}) => ({
  providerID: "opencode-go",
  id: input.id,
  modelID: input.id,
  name: input.name,
  family: input.family,
  variants: input.rungs.map((id) => ({ id })),
  cost: [{ input: input.cost[0], output: input.cost[1], cache: { read: 0, write: 0 } }],
  enabled: input.enabled ?? true,
  status: (input.status ?? "active") as "active" | "deprecated" | "alpha" | "beta",
  capabilities: { tools: input.tools ?? true, input: [], output: [] },
  time: { released: 0 },
  limit: { context: 200_000, output: 32_000 },
});

const models = [
  row({
    id: "deepseek-v4.1-flash",
    family: "deepseek-flash",
    name: "DeepSeek",
    rungs: ["low", "high", "max"],
    cost: [0.15, 0.6],
  }),
  row({
    id: "glm-5.3-flash",
    family: "glm-flash",
    name: "GLM",
    rungs: ["low", "high", "max"],
    cost: [0.15, 0.5],
  }),
  row({
    id: "minimax-m3.1-flash-free",
    family: "minimax",
    name: "MiniMax",
    rungs: ["low", "medium", "high", "xhigh", "max"],
    cost: [0, 0],
  }),
  row({ id: "muse-spark", family: "muse", name: "Muse", rungs: [], cost: [0.1, 0.2] }),
  row({
    id: "kimi-k3",
    family: "kimi-k3",
    name: "Kimi",
    rungs: ["max"],
    cost: [3, 15],
    enabled: false,
  }),
  row({
    id: "old",
    family: "old",
    name: "Old",
    rungs: ["high"],
    cost: [1, 2],
    status: "deprecated",
  }),
  row({
    id: "no-tools",
    family: "no-tools",
    name: "No Tools",
    rungs: ["high"],
    cost: [1, 1],
    tools: false,
  }),
] as unknown as Parameters<typeof catalogue>[0];

const config = {
  $schema: "./schema.json",
  setup: "declined",
  provider: "opencode-go",
  models: {
    "no-tools": "opencode-go/no-tools",
    "deepseek-flash": "opencode-go/deepseek-v4.1-flash",
    minimax: "opencode-go/minimax-m3.1-flash-free",
    muse: "opencode-go/muse-spark",
    "glm-flash": "opencode-go/glm-5.3-flash#high",
    dead: "opencode-go/kimi-k3",
    ghost: "opencode-go/ghost",
  },
  priority: ["no-tools", "deepseek-flash", "minimax", "muse", "glm-flash", "dead", "ghost"],
  crosscheck: ["deepseek-flash", "minimax", "muse", "glm-flash"],
  profiles: {
    mechanical: { effort: "low", match: "one command", why: "cheap" },
    worker: { effort: "high", crosscheck: { effort: "high" }, agent: "sicko" },
    pinned: { model: ["ghost", "glm-flash"] },
    lost: { effort: "xhigh" },
    empty: { match: "nothing" },
  },
  dictionary: "relative/dictionary.json",
};

const project = async () => {
  const at = scratch();
  await Bun.write(`${at}/.keep`, "");
  await Bun.write(`${at}/spectre.json`, JSON.stringify(config));
  return at;
};

describe("the page reads the repository's own file", () => {
  test("a file with no config reads with the default profiles enabled, and says there is no file", async () => {
    const at = scratch();
    await Bun.write(`${at}/.keep`, "");
    const draft = await read(at);
    expect(draft.directory).toBe(at);
    expect(draft.source).toBeUndefined();
    expect(draft.problems).toEqual([]);
    expect(draft.models).toEqual([]);
    expect(draft.profiles.map((one) => one.name)).toEqual([
      "mechanical",
      "search",
      "worker",
      "judgment",
      "thinking",
      "deep",
      "refactor",
    ]);
    expect(draft.profiles.every((one) => one.enabled !== false)).toBe(true);
  });

  test("a file with configured profiles marks unconfigured default profiles as disabled", async () => {
    const draft = await read(await project());
    const enabled = draft.profiles.filter((one) => one.enabled !== false).map((one) => one.name);
    const disabled = draft.profiles.filter((one) => one.enabled === false).map((one) => one.name);
    expect(enabled).toEqual(["mechanical", "worker", "pinned", "lost", "empty"]);
    expect(disabled).toEqual(["search", "judgment", "thinking", "deep", "refactor"]);
  });

  test("the global file is not folded into the draft", async () => {
    const at = await project();
    const global = scratch();
    await Bun.write(`${global}/.keep`, "");
    await Bun.write(
      `${global}/spectre.json`,
      JSON.stringify({ models: { global: "opencode-go/ghost" }, provider: "from-global" }),
    );
    const saved = Bun.env.OPENCODE_CONFIG_DIR;
    Bun.env.OPENCODE_CONFIG_DIR = global;
    try {
      const draft = await read(at);
      expect(draft.provider).toBe("opencode-go");
      expect(draft.models.map((one) => one.alias)).not.toContain("global");
    } finally {
      if (saved === undefined) delete Bun.env.OPENCODE_CONFIG_DIR;
      else Bun.env.OPENCODE_CONFIG_DIR = saved;
    }
  });

  test("the allowlist keeps the priority order", async () => {
    const draft = await read(await project());
    expect(draft.models.map((one) => one.alias)).toEqual([
      "no-tools",
      "deepseek-flash",
      "minimax",
      "muse",
      "glm-flash",
      "dead",
      "ghost",
    ]);
  });

  test("the allowlist reads priority, not the order of the models object", async () => {
    const at = scratch();
    await Bun.write(
      `${at}/spectre.json`,
      JSON.stringify({
        models: { first: "opencode-go/deepseek-v4.1-flash", second: "opencode-go/glm-5.3-flash" },
        priority: ["second", "first"],
      }),
    );
    const draft = await read(at);
    expect(draft.models.map((one) => [one.alias, one.priority])).toEqual([
      ["second", 1],
      ["first", 2],
    ]);
  });

  test("a save writes the priority order the page shows", async () => {
    const at = await project();
    const draft = await read(at);
    const moved = {
      ...draft,
      models: [...draft.models].reverse().map((one, index) => ({ ...one, priority: index + 1 })),
    };
    await save(moved);
    const written = (await Bun.file(`${at}/spectre.json`).json()) as {
      priority: ReadonlyArray<string>;
    };
    expect(written.priority).toEqual(moved.models.map((one) => one.alias));
  });

  test("the crosscheck order is read as its own list and saved", async () => {
    const at = await project();
    const draft = await read(at);
    expect(draft.crosscheck).toEqual(["deepseek-flash", "minimax", "muse", "glm-flash"]);

    await save({ ...draft, crosscheck: ["glm-flash", "muse"] });
    const written = (await Bun.file(`${at}/spectre.json`).json()) as {
      crosscheck: ReadonlyArray<string>;
    };
    expect(written.crosscheck).toEqual(["glm-flash", "muse"]);
  });

  test("a crosscheck pin is read, wins over the list, and is written back", async () => {
    const at = await project();
    const draft = await read(at);
    const pinned: Draft = {
      ...draft,
      profiles: draft.profiles.map((one) =>
        one.name === "worker"
          ? { ...one, crosscheck: { effort: "high", pinned: "glm-flash" } }
          : one,
      ),
    };
    const worker = pinned.profiles.find((one) => one.name === "worker");
    expect(worker?.crosscheck?.pinned).toBe("glm-flash");
    const resolved = resolve(pinned, catalogue(models)).find((one) => one.profile === "worker");
    expect(resolved?.crosscheck).toBe("opencode-go/glm-5.3-flash#high");
    expect(resolved?.crosscheckCost).toBe("$0.15/$0.5");

    await save(pinned);
    const written = (await Bun.file(`${at}/spectre.json`).json()) as {
      profiles: Record<string, { crosscheck?: { model?: string; effort?: string } }>;
    };
    expect(written.profiles.worker?.crosscheck).toEqual({ effort: "high", model: "glm-flash" });
  });

  test("a crosscheck pin the allowlist does not hold is a problem", async () => {
    const at = scratch();
    await Bun.write(
      `${at}/spectre.json`,
      JSON.stringify({
        models: { first: "opencode-go/deepseek-v4.1-flash" },
        priority: ["first"],
        profiles: {
          worker: { effort: "high", crosscheck: { effort: "high", model: "ghost" } },
        },
      }),
    );
    const found = resolve(await read(at), catalogue(models));
    expect(found[0]?.problem).toContain(
      'profiles.worker.crosscheck.model: "ghost" is not an allowed model',
    );
  });

  test("a file with no crosscheck list offers every model in priority order", async () => {
    const at = scratch();
    await Bun.write(
      `${at}/spectre.json`,
      JSON.stringify({
        models: { first: "opencode-go/deepseek-v4.1-flash", second: "opencode-go/glm-5.3-flash" },
        priority: ["second", "first"],
      }),
    );
    const draft = await read(at);
    expect(draft.crosscheck).toEqual(["second", "first"]);
  });

  test("a crosscheck alias that is not in the allowlist is a problem, not a row", async () => {
    const at = scratch();
    await Bun.write(
      `${at}/spectre.json`,
      JSON.stringify({
        models: { first: "opencode-go/deepseek-v4.1-flash" },
        priority: ["first"],
        crosscheck: ["ghost"],
      }),
    );
    const draft = await read(at);
    expect(draft.crosscheck).toEqual([]);
    expect(draft.problems.join("\n")).toContain('crosscheck: "ghost" is not a model');
  });

  test("a profile with no effort and no pin says so", async () => {
    const draft = await read(await project());
    const empty = draft.profiles.find((one) => one.name === "empty");
    expect(empty?.effort).toBeUndefined();
    expect(empty?.pinned).toBeUndefined();
  });

  test("an omitted agent resolves through defaultAgentFor and stays omitted on save", async () => {
    const at = await project();
    const draft = await read(at);
    const agents = Object.fromEntries(
      draft.profiles
        .filter((one) =>
          ["mechanical", "search", "worker", "judgment", "pinned"].includes(one.name),
        )
        .map((one) => [one.name, one.agent]),
    );
    expect(agents).toEqual({
      mechanical: "operator",
      search: "operator",
      worker: "sicko",
      judgment: "spectre",
      pinned: "spectre",
    });

    await save(draft);
    const written = (await Bun.file(`${at}/spectre.json`).json()) as {
      profiles: Record<string, { agent?: string }>;
    };
    expect(written.profiles.mechanical?.agent).toBeUndefined();
    expect(written.profiles.pinned?.agent).toBeUndefined();
  });
});

describe("the page reads the directory the session is in", () => {
  const at = (directory: string) => ({
    location: { directory: AbsolutePath.make(directory) },
  });
  const sessions = { ses_main: at("/main"), ses_worktree: at("/worktree") };
  const session = (id: string) => sessions[id as keyof typeof sessions];

  test("the named session wins over the location the TUI opened in", () => {
    expect(
      directoryOf({
        sessionID: "ses_worktree",
        session,
        route: { type: "home" },
        location: { directory: "/main" },
        fallback: "/",
      }),
    ).toBe("/worktree");
  });

  test("the route's session answers when no session is named", () => {
    expect(
      directoryOf({
        session,
        route: { type: "session", sessionID: "ses_worktree" },
        location: { directory: "/main" },
        fallback: "/",
      }),
    ).toBe("/worktree");
  });

  test("the TUI's own location is the fallback, never a guess", () => {
    expect(
      directoryOf({
        session: () => undefined,
        route: { type: "home" },
        location: { directory: "/main" },
        fallback: "/",
      }),
    ).toBe("/main");
    expect(
      directoryOf({
        session: () => undefined,
        route: { type: "home" },
        location: undefined,
        fallback: "/",
      }),
    ).toBe("/");
  });
});

describe("the page decodes the host's catalogue rows", () => {
  test("a complete row becomes the row the resolver reads", () => {
    const [one] = models;
    if (one === undefined) throw new Error("the fixture holds no row");
    expect(catalogue([one])).toEqual([
      {
        providerID: "opencode-go",
        id: "deepseek-v4.1-flash",
        name: "DeepSeek",
        family: "deepseek-flash",
        rungs: ["low", "high", "max"],
        costInput: 0.15,
        costOutput: 0.6,
        enabled: true,
        status: "active",
        tools: true,
      },
    ]);
  });

  test("a row the schema refuses is left out, not guessed", () => {
    const { limit: _limit, ...partial } = row({
      id: "glm-5.3-flash",
      family: "glm-flash",
      name: "GLM",
      rungs: [],
      cost: [0, 0],
    });
    expect(catalogue([partial])).toEqual([]);
  });
});

describe("the page resolves what the tool resolves", () => {
  test("a profile spends the first allowed model that meets its effort", async () => {
    const at = await project();
    const rows = resolve(await read(at), catalogue(models));
    const mechanical = rows.find((one) => one.profile === "mechanical");
    expect(mechanical?.alias).toBe("deepseek-flash");
    expect(mechanical?.ref).toBe("opencode-go/deepseek-v4.1-flash#low");
    expect(mechanical?.rung).toBe("low");
    expect(mechanical?.cost).toBe("$0.15/$0.6");
  });

  test("a second opinion comes from the first different family in the priority order", async () => {
    const at = await project();
    const rows = resolve(await read(at), catalogue(models));
    const worker = rows.find((one) => one.profile === "worker");
    expect(worker?.ref).toBe("opencode-go/deepseek-v4.1-flash#high");
    expect(worker?.crosscheck).toContain("minimax");
  });

  test("a pin the allowlist does not hold is a problem, not a guess", async () => {
    const at = await project();
    const rows = resolve(await read(at), catalogue(models));
    const pinned = rows.find((one) => one.profile === "pinned");
    expect(pinned?.ref).toBeUndefined();
    expect(pinned?.problem).toContain("ghost");
  });

  test("a profile that states no requirement says so", async () => {
    const at = await project();
    const rows = resolve(await read(at), catalogue(models));
    const empty = rows.find((one) => one.profile === "empty");
    expect(empty?.problem).toContain("states no effort and no model");
  });
});

describe("the effort dots fit the four levels the defaults spend", () => {
  test("low, medium, high and max each fill one more dot", () => {
    expect(effortDots("low")).toBe("●○○○");
    expect(effortDots("medium")).toBe("●●○○");
    expect(effortDots("high")).toBe("●●●○");
    expect(effortDots("max")).toBe("●●●●");
  });

  test("the ends and the neighbours collapse onto the same four dots", () => {
    expect(effortDots("none")).toBe("○○○○");
    expect(effortDots(undefined)).toBe("○○○○");
    expect(effortDots("minimal")).toBe("●○○○");
    expect(effortDots("xhigh")).toBe("●●●○");
    expect(effortDots("turbo")).toBe("○○○○");
  });
});

describe("the page writes through the writer", () => {
  test("the save keeps the keys the page does not edit, and drops the decline", async () => {
    const at = await project();
    const draft = await read(at);
    await save({
      ...draft,
      profiles: draft.profiles.map((one) =>
        one.name === "mechanical" ? { ...one, effort: "high" } : one,
      ),
    });
    const written = (await Bun.file(`${at}/spectre.json`).json()) as Record<string, unknown>;
    expect(written.$schema).toBe("./schema.json");
    expect(written.dictionary).toBe("relative/dictionary.json");
    expect(written.setup).toBeUndefined();
    const profiles = written.profiles as Record<string, { effort?: string }>;
    expect(profiles.mechanical?.effort).toBe("high");
  });

  test("a file that does not decode is reported, refused, and left alone", async () => {
    const at = await project();
    await Bun.write(`${at}/spectre.json`, "{ broken");
    const draft = await read(at);
    expect(draft.source).toBe(`${at}/spectre.json`);
    expect(draft.problems[0]).toContain(`${at}/spectre.json`);
    await expect(save(draft)).rejects.toThrow();
    expect(await Bun.file(`${at}/spectre.json`).text()).toBe("{ broken");
  });
});

describe("a disabled profile survives a save", () => {
  const projectWith = async (profiles: Record<string, unknown>) => {
    const at = scratch();
    await Bun.write(
      `${at}/spectre.json`,
      JSON.stringify({
        models: { first: "opencode-go/deepseek-v4.1-flash" },
        priority: ["first"],
        profiles,
      }),
    );
    return at;
  };

  test("a disabled custom profile survives a save", async () => {
    const at = await projectWith({
      "custom-keep": { effort: "high", match: "custom surface", why: "keep this one" },
      worker: { effort: "high" },
    });
    const draft = await read(at);
    await save({
      ...draft,
      profiles: draft.profiles.map((one) =>
        one.name === "custom-keep" ? { ...one, enabled: false } : one,
      ),
    });

    const written = (await Bun.file(`${at}/spectre.json`).json()) as {
      profiles: Record<string, { enabled?: boolean }>;
    };
    expect(written.profiles["custom-keep"]).toBeDefined();
    expect(written.profiles["custom-keep"]?.enabled).toBe(false);

    const again = await read(at);
    const kept = again.profiles.find((one) => one.name === "custom-keep");
    expect(kept?.enabled).toBe(false);
    expect(kept?.effort).toBe("high");
    expect(kept?.match).toBe("custom surface");
  });

  test("disabling the last profile does not re-enable the defaults", async () => {
    const at = await projectWith({
      "custom-keep": { effort: "high", match: "custom surface" },
    });
    const draft = await read(at);
    expect(draft.profiles.filter((one) => one.enabled !== false).map((one) => one.name)).toEqual([
      "custom-keep",
    ]);

    await save({
      ...draft,
      profiles: draft.profiles.map((one) =>
        one.name === "custom-keep" ? { ...one, enabled: false } : one,
      ),
    });

    const again = await read(at);
    const kept = again.profiles.find((one) => one.name === "custom-keep");
    expect(kept?.enabled).toBe(false);
    expect(again.profiles.every((one) => one.enabled === false)).toBe(true);
  });
});

describe("sessionDefaultDraft seeds unconfigured directories from the session model", () => {
  const catalog = catalogue([
    {
      ...row({
        id: "gemini-4-carbon",
        family: "gemini-carbon",
        name: "Gemini 4 Carbon",
        rungs: ["low", "medium", "high"],
        cost: [0.5, 2],
      }),
      providerID: "github-copilot",
    },
    row({
      id: "sparse-model",
      family: "sparse",
      name: "Sparse",
      rungs: ["low", "high", "max"],
      cost: [0.2, 0.8],
    }),
    row({
      id: "muse-spark",
      family: "muse",
      name: "Muse",
      rungs: [],
      cost: [0.1, 0.2],
    }),
    row({
      id: "disabled-one",
      family: "disabled",
      name: "Disabled",
      rungs: ["high"],
      cost: [1, 1],
      enabled: false,
    }),
    row({
      id: "deprecated-one",
      family: "deprecated",
      name: "Deprecated",
      rungs: ["high"],
      cost: [1, 1],
      status: "deprecated",
    }),
    row({
      id: "toolless-one",
      family: "toolless",
      name: "Toolless",
      rungs: ["high"],
      cost: [1, 1],
      tools: false,
    }),
  ] as unknown as Parameters<typeof catalogue>[0]);

  const cappedModel = catalog.find((one) => one.id === "gemini-4-carbon");
  const sparseModel = catalog.find((one) => one.id === "sparse-model");
  const floorModel = catalog.find((one) => one.id === "muse-spark");
  const disabledModel = catalog.find((one) => one.id === "disabled-one");
  const deprecatedModel = catalog.find((one) => one.id === "deprecated-one");
  const toollessModel = catalog.find((one) => one.id === "toolless-one");

  test("clampModelEffort clamps higher efforts down, steps gaps up, and maps floor models to none", () => {
    if (!cappedModel || !sparseModel || !floorModel) throw new Error("missing fixture models");
    expect(clampModelEffort(cappedModel, "minimal")).toBe("low");
    expect(clampModelEffort(cappedModel, "low")).toBe("low");
    expect(clampModelEffort(cappedModel, "medium")).toBe("medium");
    expect(clampModelEffort(cappedModel, "high")).toBe("high");
    expect(clampModelEffort(cappedModel, "xhigh")).toBe("high");
    expect(clampModelEffort(cappedModel, "max")).toBe("high");
    expect(clampModelEffort(cappedModel, undefined)).toBe("low");

    expect(clampModelEffort(sparseModel, "medium")).toBe("high");
    expect(clampModelEffort(sparseModel, "xhigh")).toBe("max");

    expect(clampModelEffort(floorModel, "low")).toBe("none");
    expect(clampModelEffort(floorModel, "high")).toBe("none");
    expect(clampModelEffort(floorModel, "max")).toBe("none");
    expect(clampModelEffort(floorModel, undefined)).toBe("none");
  });

  test("binds all 7 default profiles to the session model, turns crosscheck off, and clamps unsupported efforts", async () => {
    if (!cappedModel) throw new Error("missing cappedModel");
    const at = scratch();
    await Bun.write(`${at}/.keep`, "");
    const blank = await read(at);

    const seeded = sessionDefaultDraft(blank, cappedModel);
    expect(seeded.source).toBeUndefined();
    expect(seeded.provider).toBe("github-copilot");
    expect(seeded.models).toEqual([
      { alias: "gemini-carbon", ref: "github-copilot/gemini-4-carbon", priority: 1 },
    ]);
    expect(seeded.crosscheck).toEqual([]);
    expect(seeded.profiles).toHaveLength(7);
    expect(seeded.profiles.every((one) => one.crosscheck === undefined)).toBe(true);
    expect(seeded.profiles.find((one) => one.name === "mechanical")?.effort).toBe("low");
    expect(seeded.profiles.find((one) => one.name === "deep")?.effort).toBe("high");

    const resolved = resolve(seeded, catalog);
    expect(resolved).toHaveLength(7);
    expect(resolved.every((one) => one.problem === undefined)).toBe(true);
    expect(resolved.every((one) => one.crosscheck === undefined)).toBe(true);
    expect(resolved.every((one) => one.crosscheckProblem === undefined)).toBe(true);
    expect(resolved.find((one) => one.profile === "mechanical")?.ref).toBe(
      "github-copilot/gemini-4-carbon#low",
    );
    expect(resolved.find((one) => one.profile === "deep")?.ref).toBe(
      "github-copilot/gemini-4-carbon#high",
    );
  });

  test("handles floor models with zero rungs cleanly with no resolution errors", async () => {
    if (!floorModel) throw new Error("missing floorModel");
    const at = scratch();
    await Bun.write(`${at}/.keep`, "");
    const blank = await read(at);

    const seeded = sessionDefaultDraft(blank, floorModel);
    expect(seeded.source).toBeUndefined();
    expect(seeded.provider).toBe("opencode-go");
    expect(seeded.models).toEqual([{ alias: "muse", ref: "opencode-go/muse-spark", priority: 1 }]);
    expect(seeded.profiles.every((one) => one.effort === "none")).toBe(true);
    expect(seeded.profiles.every((one) => one.crosscheck === undefined)).toBe(true);

    const resolved = resolve(seeded, catalog);
    expect(resolved).toHaveLength(7);
    expect(resolved.every((one) => one.problem === undefined)).toBe(true);
    expect(resolved.every((one) => one.ref === "opencode-go/muse-spark")).toBe(true);
    expect(resolved.every((one) => one.rung === undefined)).toBe(true);
  });

  test("leaves configured, broken, populated, or unusable-model drafts untouched", async () => {
    if (!cappedModel) throw new Error("missing cappedModel");
    const at = scratch();
    await Bun.write(`${at}/.keep`, "");
    const blank = await read(at);

    const configured = await read(await project());
    expect(sessionDefaultDraft(configured, cappedModel)).toBe(configured);

    const broken: Draft = { ...blank, problems: ["bad json"] };
    expect(sessionDefaultDraft(broken, cappedModel)).toBe(broken);

    const populated: Draft = {
      ...blank,
      models: [{ alias: "muse", ref: "opencode-go/muse-spark", priority: 1 }],
    };
    expect(sessionDefaultDraft(populated, cappedModel)).toBe(populated);

    expect(sessionDefaultDraft(blank, undefined)).toBe(blank);
    expect(sessionDefaultDraft(blank, disabledModel)).toBe(blank);
    expect(sessionDefaultDraft(blank, deprecatedModel)).toBe(blank);
    expect(sessionDefaultDraft(blank, toollessModel)).toBe(blank);
  });

  test("resolveEffectiveDraft falls back to the session model when spectre.json has empty models or unavailable models", async () => {
    if (!cappedModel) throw new Error("missing cappedModel");

    const emptyModelsDir = scratch();
    await Bun.write(
      `${emptyModelsDir}/spectre.json`,
      JSON.stringify({
        provider: "github-copilot",
        models: {},
        priority: [],
        crosscheck: [],
        profiles: {
          worker: { effort: "high", crosscheck: { effort: "high" } },
          deep: { effort: "max", crosscheck: { effort: "max" } },
        },
      }),
    );
    const emptyDraft = await read(emptyModelsDir);
    const emptyEffective = resolveEffectiveDraft(emptyDraft, catalog, cappedModel);
    expect(emptyEffective.fallback).toBe("empty-models");
    expect(emptyEffective.clean.provider).toBe("github-copilot");
    expect(
      resolve(emptyEffective.clean, catalog).map((one) => [one.profile, one.ref, one.problem]),
    ).toEqual([
      ["worker", "github-copilot/gemini-4-carbon#high", undefined],
      ["deep", "github-copilot/gemini-4-carbon#high", undefined],
    ]);

    const unavailableDir = scratch();
    await Bun.write(
      `${unavailableDir}/spectre.json`,
      JSON.stringify({
        provider: "opencode-go",
        models: { beam: "opencode-go/beam-free" },
        priority: ["beam"],
        profiles: {
          mechanical: { effort: "low", model: "beam" },
          deep: { effort: "max", crosscheck: { effort: "max" } },
        },
      }),
    );
    const unavailableDraft = await read(unavailableDir);
    const unavailableEffective = resolveEffectiveDraft(unavailableDraft, catalog, cappedModel);
    expect(unavailableEffective.fallback).toBe("unavailable-models");
    expect(unavailableEffective.clean.provider).toBe("github-copilot");
    expect(
      resolve(unavailableEffective.clean, catalog).map((one) => [
        one.profile,
        one.ref,
        one.problem,
      ]),
    ).toEqual([
      ["mechanical", "github-copilot/gemini-4-carbon#low", undefined],
      ["deep", "github-copilot/gemini-4-carbon#high", undefined],
    ]);
  });
});

describe("linked worktree read and save keep the linked worktree clean", () => {
  const git = async (cwd: string, args: ReadonlyArray<string>) => {
    const proc = Bun.spawn(
      [
        "git",
        "-c",
        "user.name=Test",
        "-c",
        "user.email=test@example.com",
        "-c",
        "commit.gpgsign=false",
        ...args,
      ],
      { cwd, stdout: "pipe", stderr: "pipe" },
    );
    const [out, err, code] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ]);
    if (code !== 0) throw new Error(`git ${args.join(" ")} failed (${code}): ${err}`);
    return out.trim();
  };

  test("saving from a clean linked worktree writes main/spectre.json so git worktree remove succeeds without --force", async () => {
    const mainDir = scratch();
    const linkedDir = scratch();
    await Bun.write(`${mainDir}/README.md`, "root\n");
    await git(mainDir, ["init", "-b", "main"]);
    await git(mainDir, ["add", "README.md"]);
    await git(mainDir, ["commit", "-m", "init"]);
    await git(mainDir, ["worktree", "add", "-b", "swarm-worker-1", linkedDir]);

    const blank = await read(linkedDir);
    expect(blank.source).toBeUndefined();

    const writtenPath = await save({
      ...blank,
      provider: "opencode-go",
      models: [{ alias: "minimax", ref: "opencode-go/minimax-m3.1-flash-free", priority: 1 }],
      crosscheck: [],
    });

    const canonicalMain = await git(mainDir, [
      "rev-parse",
      "--path-format=absolute",
      "--show-toplevel",
    ]);
    expect(writtenPath).toBe(`${canonicalMain}/spectre.json`);
    expect(await Bun.file(`${linkedDir}/spectre.json`).exists()).toBe(false);
    expect(await git(linkedDir, ["status", "--porcelain"])).toBe("");

    const reloaded = await read(linkedDir);
    expect(reloaded.source).toBe(`${canonicalMain}/spectre.json`);
    expect(reloaded.provider).toBe("opencode-go");
    expect(reloaded.models.map((one) => one.alias)).toEqual(["minimax"]);

    await git(mainDir, ["worktree", "remove", linkedDir]);
    expect(await Bun.file(`${canonicalMain}/spectre.json`).exists()).toBe(true);
  });
});
