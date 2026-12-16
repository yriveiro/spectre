import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { Tool } from "@opencode/plugin/effect";
import { Effect } from "effect";
import { type Page, routing } from "../../tools/definitions/routing";
import { context, type Generate, type SessionModel, type Sessions, useScratch } from "./fixture";

type AssertInput = {
  readonly sessionID: string;
  readonly agent?: string;
  readonly action: string;
  readonly resources: ReadonlyArray<string>;
};

const scratch = useScratch();

/** A catalogue row as the tool reads it. Thin, because the normalizer is total. */
type Thin = {
  readonly providerID: string;
  readonly id: string;
  readonly family?: string;
  readonly variants: ReadonlyArray<{ readonly id: string }>;
};

const listOf = (models: ReadonlyArray<Thin>) => () =>
  Effect.succeed({ location: {}, data: models });

const invoke = (
  directory: string,
  input: { profile?: string; task?: string; setup?: "accepted" | "declined" } = {},
  list?: () => Effect.Effect<unknown, unknown>,
  session?: {
    readonly id: string;
    readonly sessions: Sessions;
    readonly defaultModel?: SessionModel;
  },
  options: {
    readonly decide?: () => Effect.Effect<unknown, unknown>;
    readonly assert?: (input: AssertInput) => Effect.Effect<void, unknown>;
    readonly generate?: Generate;
  } = {},
): Promise<{ readonly output: Page }> => {
  const sessions = session?.sessions ?? { ses_project: directory };
  const sessionID = session?.id ?? "ses_project";
  const row = sessions[sessionID];
  const sessionDirectory = typeof row === "string" ? row : row?.directory;
  const base = context(
    directory,
    list,
    sessions,
    options.decide,
    session?.defaultModel,
    sessionDirectory,
    options.generate,
  );
  const ctx =
    options.assert === undefined
      ? base
      : ({ ...base, permission: { assert: options.assert } } as unknown as typeof base);
  const run = routing(ctx).execute as unknown as (
    given: typeof input,
    context: { readonly sessionID: string; readonly agent: string },
  ) => Effect.Effect<{ output: Page }>;
  return Effect.runPromise(run(input, { sessionID, agent: "build" }));
};

const call = async (
  directory: string,
  input: { profile?: string; task?: string; setup?: "accepted" | "declined" } = {},
  list?: () => Effect.Effect<unknown, unknown>,
  session?: {
    readonly id: string;
    readonly sessions: Sessions;
    readonly defaultModel?: SessionModel;
  },
  options: {
    readonly decide?: () => Effect.Effect<unknown, unknown>;
    readonly assert?: (input: AssertInput) => Effect.Effect<void, unknown>;
    readonly generate?: Generate;
  } = {},
) => {
  const given =
    input.profile !== undefined || input.task !== undefined || input.setup !== undefined
      ? input
      : { task: "resolve the routing table" };
  return (await invoke(directory, given, list, session, options)).output;
};

const callFailure = async (
  directory: string,
  input: { profile?: string; task?: string; setup?: "accepted" | "declined" } = {},
  options: {
    readonly decide?: () => Effect.Effect<unknown, unknown>;
    readonly assert?: (input: AssertInput) => Effect.Effect<void, unknown>;
    readonly generate?: Generate;
  } = {},
): Promise<unknown> =>
  invoke(directory, input, undefined, undefined, options).then(
    (result) => result.output,
    (error: unknown) => error,
  );

/** The answer, once the test states which status it expects. */
const at = <S extends Page["status"]>(out: Page, status: S): Extract<Page, { status: S }> => {
  expect(out.status).toBe(status);
  return out as Extract<Page, { status: S }>;
};

/** One model that clears a requirement, one that stops under it. */
const LADDERS: ReadonlyArray<Thin> = [
  { providerID: "acme", id: "falcon-mini", variants: [{ id: "none" }, { id: "high" }] },
  { providerID: "acme", id: "falcon-low", variants: [{ id: "none" }] },
];

/** A ladder with room above `high`, so a judge can spend one rung up. */
const ESCALATION_LADDER: ReadonlyArray<Thin> = [
  {
    providerID: "acme",
    id: "falcon-mini",
    variants: [{ id: "high" }, { id: "xhigh" }, { id: "max" }],
  },
];

/** Two families, so a second opinion has somewhere to come from. */
const FAMILIES: ReadonlyArray<Thin> = [
  { providerID: "acme", id: "falcon-mini", family: "falcon", variants: [{ id: "high" }] },
  { providerID: "acme", id: "falcon-max", family: "raptor", variants: [{ id: "high" }] },
];

const THREE_FAMILIES: ReadonlyArray<Thin> = [
  ...FAMILIES,
  { providerID: "acme", id: "falcon-third", family: "third", variants: [{ id: "high" }] },
];

const good = JSON.stringify({
  ...allow({ light: "acme/falcon-mini" }),
  profiles: { explorer: { effort: "high", match: "one named file", why: "w" } },
});

/** The models and their explicit priority, in the order the object lists them. */
function allow(models: Record<string, string>) {
  return { models, priority: Object.keys(models) };
}

/**
 * Two profiles one word apart, and the judge the config asks for. The System
 * One arm answers from the host's decision call, which a test injects.
 */
const withJudge = (judge: Record<string, string>): string =>
  JSON.stringify({
    ...allow({ light: "acme/falcon-mini" }),
    profiles: {
      explorer: { effort: "high", match: "Use when one named file has to be read" },
      designer: { effort: "high", match: "Use when a design decision spans several files" },
    },
    judge,
  });

const judged = withJudge({ kind: "jev", model: "acme/jev-1" });

/** The same judge, over profiles already at the top rung, so nothing is above them. */
const atCeiling = JSON.stringify({
  ...allow({ light: "acme/falcon-mini" }),
  profiles: {
    explorer: { effort: "max", match: "Use when one named file has to be read" },
    designer: { effort: "max", match: "Use when a design decision spans several files" },
  },
  judge: { kind: "jev", model: "acme/jev-1" },
});

/** A decision answer that names `explorer` at `confidence`, with its runner-up. */
const answersWith = (confidence: number) => () =>
  Effect.succeed({
    answers: [
      {
        name: "profile",
        type: "choice",
        choice: "explorer",
        probabilities: [
          { value: "explorer", probability: confidence },
          { value: "designer", probability: 0.11 },
        ],
      },
    ],
  });

/** A decision answer that names `explorer`, with its runner-up. */
const answers = answersWith(0.82);

/** The task that names the words of the first profile and none of the second. */
const EXPLORE = "read one named file and say what it holds";

describe("tools.spectre.routing", () => {
  test("a good config resolves a profile and names the ref to spend", async () => {
    await scratch.writeProject(good);
    const out = at(await call(scratch.projectDir()), "resolved");

    expect(out.profiles).toHaveLength(1);
    expect(out.profiles[0]).toMatchObject({
      name: "explorer",
      match: "one named file",
      effort: "high",
      agent: "spectre",
      model: {
        ref: "acme/falcon-mini#high",
        rung: "high",
        pinned: false,
        steppedUp: false,
        below: "none",
        rungs: ["none", "high"],
        cost: { input: 0, output: 0 },
      },
      excluded: [],
    });
    expect(out.models).toEqual([
      {
        name: "light",
        model: "acme/falcon-mini",
        priority: 1,
        family: undefined,
        rungs: ["none", "high"],
        cost: { input: 0, output: 0 },
      },
    ]);
    expect(out.crosscheck).toMatchObject([
      { name: "light", model: "acme/falcon-mini", priority: 1 },
    ]);
    expect(out.sources).toEqual([`${scratch.projectDir()}/spectre.json`]);
    expect(out.asked).toEqual([]);
  });

  test("the config is read from the invoking session's directory, not the plugin's", async () => {
    await scratch.writeProject(good);
    const worktree = `${scratch.projectDir()}-worktree`;
    await Bun.write(
      `${worktree}/spectre.json`,
      JSON.stringify({
        ...allow({ max: "acme/falcon-max" }),
        profiles: { explorer: { effort: "high", match: "one named file" } },
      }),
    );

    const out = at(
      await call(scratch.projectDir(), {}, undefined, {
        id: "ses_worktree",
        sessions: { ses_worktree: worktree },
      }),
      "resolved",
    );

    expect(out.sources).toEqual([`${worktree}/spectre.json`]);
    expect(out.profiles[0]?.model.ref).toBe("acme/falcon-max#high");
  });

  test("a session that moved reads the new directory on the next call and asks setup when it has no file", async () => {
    await scratch.writeProject(good);
    const sessions = { ses_live: scratch.projectDir() };
    const before = at(
      await call(scratch.projectDir(), {}, undefined, { id: "ses_live", sessions }),
      "resolved",
    );
    expect(before.sources).toEqual([`${scratch.projectDir()}/spectre.json`]);

    const moved = `${scratch.projectDir()}-moved`;
    await Bun.write(`${moved}/.keep`, "");
    sessions.ses_live = moved;
    const after = at(
      await call(scratch.projectDir(), {}, undefined, { id: "ses_live", sessions }),
      "setup",
    );
    expect(after.source).toBe(`${moved}/spectre.json`);
  });

  test("a session that cannot be read is a problem, not the plugin's directory", async () => {
    await scratch.writeProject(good);
    const out = at(
      await call(scratch.projectDir(), {}, undefined, { id: "ses_missing", sessions: {} }),
      "problems",
    );
    expect(out.problems).toContain("ses_missing");
    expect(out.problems).toContain("could not be read");
  });

  test("a global file with no allowlist does not stop the setup question", async () => {
    await scratch.writeGlobal(JSON.stringify({ dictionary: "words.json" }));
    const out = at(await call(scratch.projectDir()), "setup");
    expect(out.source).toBe(`${scratch.projectDir()}/spectre.json`);
    expect(out.models.length).toBeGreaterThan(0);
  });

  test("a global allowlist resolves a repository with no project file", async () => {
    await scratch.writeGlobal(
      JSON.stringify({
        ...allow({ light: "acme/falcon-mini" }),
        profiles: { explorer: { effort: "high", match: "one named file" } },
      }),
    );
    const out = at(await call(scratch.projectDir()), "resolved");
    expect(out.sources).toEqual([`${scratch.globalDir()}/spectre.json`]);
    expect(out.profiles[0]?.model.ref).toBe("acme/falcon-mini#high");
  });

  test("the first qualifying candidate is spent, and a candidate under the bar reports its capacity", async () => {
    await scratch.writeProject(
      JSON.stringify({
        ...allow({ light: "acme/falcon-mini", tiny: "acme/falcon-low" }),
        profiles: { work: { effort: "high", match: "w" } },
      }),
    );
    const out = at(await call(scratch.projectDir(), {}, listOf(LADDERS)), "resolved");

    expect(out.profiles[0]?.model.ref).toBe("acme/falcon-mini#high");
    expect(out.profiles[0]?.excluded).toEqual([
      {
        name: "tiny",
        ref: "acme/falcon-low",
        reason: 'cannot reach "high". Its highest rung is "none"',
        rungs: ["none"],
        reaches: "none",
      },
    ]);
  });

  test("the priority array wins over the order of the models object", async () => {
    await scratch.writeProject(
      JSON.stringify({
        ...allow({ light: "acme/falcon-mini", other: "acme/falcon-max" }),
        priority: ["other", "light"],
        profiles: { work: { effort: "high", match: "w" } },
      }),
    );
    const out = at(await call(scratch.projectDir(), {}, listOf(FAMILIES)), "resolved");

    expect(out.profiles[0]?.model.ref).toBe("acme/falcon-max#high");
    expect(out.models.map((one) => [one.name, one.priority])).toEqual([
      ["other", 1],
      ["light", 2],
    ]);
  });

  test("a priority entry that names no model is a problem", async () => {
    await scratch.writeProject(
      JSON.stringify({
        ...allow({ light: "acme/falcon-mini" }),
        priority: ["light", "ghost"],
        profiles: { work: { effort: "high", match: "w" } },
      }),
    );
    const out = at(await call(scratch.projectDir(), {}, listOf(FAMILIES)), "problems");
    expect(out.problems).toContain('priority: "ghost" is not a model in models');
  });

  test("a repeated crosscheck alias is reported once", async () => {
    await scratch.writeProject(
      JSON.stringify({
        ...allow({ light: "acme/falcon-mini", other: "acme/falcon-max" }),
        crosscheck: ["light", "light"],
        profiles: { work: { effort: "high", match: "w" } },
      }),
    );
    const out = at(await call(scratch.projectDir(), {}, listOf(FAMILIES)), "problems");
    expect(
      out.problems.split("\n").filter((line) => line === 'crosscheck: "light" is listed twice.'),
    ).toHaveLength(1);
  });

  test("a config with no priority order is a problem", async () => {
    await scratch.writeProject(
      JSON.stringify({
        models: { light: "acme/falcon-mini" },
        profiles: { work: { effort: "high", match: "w" } },
      }),
    );
    const out = at(await call(scratch.projectDir()), "problems");
    expect(out.problems).toContain("priority: states no priority order");
    expect(out.models).toBeUndefined();
    expect(out.crosscheck).toBeUndefined();
  });

  test("a profile problem does not hide a valid model and crosscheck order", async () => {
    await scratch.writeProject(
      JSON.stringify({
        ...allow({ light: "acme/falcon-mini", other: "acme/falcon-max" }),
        crosscheck: ["other"],
        profiles: { broken: { effort: "impossible", match: "w" } },
      }),
    );
    const out = at(await call(scratch.projectDir(), {}, listOf(FAMILIES)), "problems");

    expect(out.problems).toContain("profiles.broken.effort");
    expect(out.models?.map((one) => one.name)).toEqual(["light", "other"]);
    expect(out.crosscheck?.map((one) => one.name)).toEqual(["other"]);
  });

  test("a missing allowlist alias keeps the valid order and the valid models", async () => {
    await scratch.writeProject(
      JSON.stringify({
        ...allow({ light: "acme/falcon-mini", ghost: "acme/falcon-ghost" }),
        crosscheck: ["light"],
        profiles: { work: { effort: "high", match: "w" } },
      }),
    );
    const out = at(await call(scratch.projectDir()), "resolved");

    expect(out.models?.map((one) => one.name)).toEqual(["light"]);
    expect(out.crosscheck?.map((one) => one.name)).toEqual(["light"]);
    expect(out.warnings?.join("\n")).toContain("models.ghost");
  });

  test("a model with no thinking control is excluded, not silently dropped", async () => {
    await scratch.writeProject(
      JSON.stringify({
        ...allow({ light: "acme/falcon-mini", plain: "opencode/gpt-5" }),
        profiles: { work: { effort: "high", match: "w" } },
      }),
    );
    const out = at(await call(scratch.projectDir()), "resolved");

    expect(out.profiles[0]?.excluded).toEqual([
      {
        name: "plain",
        ref: "opencode/gpt-5",
        reason: 'has no thinking control, so it cannot reach "high"',
        rungs: [],
        reaches: undefined,
      },
    ]);
  });

  test("a pin skips the requirement and keeps the variant in the ref", async () => {
    await scratch.writeProject(
      JSON.stringify({
        ...allow({ light: "acme/falcon-mini#high" }),
        profiles: { pinned: { model: "light", match: "w" } },
      }),
    );
    const out = at(await call(scratch.projectDir()), "resolved");

    expect(out.profiles[0]?.model).toMatchObject({
      ref: "acme/falcon-mini#high",
      rung: "high",
      pinned: true,
      steppedUp: false,
    });
  });

  test("an allowlist variant is not a profile pin", async () => {
    await scratch.writeProject(
      JSON.stringify({
        ...allow({ light: "acme/falcon-mini#high" }),
        profiles: { plain: { effort: "high", match: "w" } },
      }),
    );
    const out = at(await call(scratch.projectDir(), {}, listOf(FAMILIES)), "resolved");

    expect(out.profiles[0]?.model).toMatchObject({
      ref: "acme/falcon-mini#high",
      rung: "high",
      pinned: false,
    });
  });

  test("a crosscheck from another family is returned beside the primary", async () => {
    await scratch.writeProject(
      JSON.stringify({
        ...allow({ light: "acme/falcon-mini", other: "acme/falcon-max" }),
        profiles: { judged: { effort: "high", crosscheck: { effort: "high" }, match: "w" } },
      }),
    );
    const out = at(await call(scratch.projectDir(), {}, listOf(FAMILIES)), "resolved");

    expect(out.profiles[0]?.model.ref).toBe("acme/falcon-mini#high");
    expect(out.profiles[0]?.crosscheck?.ref).toBe("acme/falcon-max#high");
  });

  test("a crosscheck keeps a variant the allowlist pinned, without a second suffix", async () => {
    await scratch.writeProject(
      JSON.stringify({
        ...allow({ light: "acme/falcon-mini", other: "acme/falcon-max#high" }),
        profiles: { judged: { effort: "high", crosscheck: { effort: "high" }, match: "w" } },
      }),
    );
    const out = at(await call(scratch.projectDir(), {}, listOf(FAMILIES)), "resolved");

    expect(out.profiles[0]?.crosscheck?.ref).toBe("acme/falcon-max#high");
    expect(out.profiles[0]?.crosscheck?.rung).toBe("high");
    expect(out.profiles[0]?.crosscheck?.pinned).toBe(false);
  });

  test("a declared crosscheck that finds no other family says so", async () => {
    await scratch.writeProject(
      JSON.stringify({
        ...allow({ light: "acme/falcon-mini", other: "acme/falcon-max" }),
        profiles: { judged: { effort: "high", crosscheck: { effort: "high" }, match: "w" } },
      }),
    );
    const same = FAMILIES.map((one) => ({ ...one, family: "falcon" }));
    const out = at(await call(scratch.projectDir(), {}, listOf(same)), "resolved");

    expect(out.profiles[0]?.crosscheck).toBeUndefined();
    expect(out.profiles[0]?.crosscheckProblem).toContain(
      "found no model in the crosscheck list from another family",
    );
  });

  test("the crosscheck list wins over the allowlist order", async () => {
    await scratch.writeProject(
      JSON.stringify({
        ...allow({
          light: "acme/falcon-mini",
          other: "acme/falcon-max",
          third: "acme/falcon-third",
        }),
        crosscheck: ["third", "other"],
        profiles: { judged: { effort: "high", crosscheck: { effort: "high" }, match: "w" } },
      }),
    );
    const out = at(await call(scratch.projectDir(), {}, listOf(THREE_FAMILIES)), "resolved");

    expect(out.profiles[0]?.model.ref).toBe("acme/falcon-mini#high");
    expect(out.profiles[0]?.crosscheck?.ref).toBe("acme/falcon-third#high");
    expect(out.crosscheck.map((one) => one.name)).toEqual(["third", "other"]);
    // The array is the fallback order. `priority` is the allowlist place, so
    // the two orders stay distinct and each field keeps one meaning.
    expect(out.crosscheck.map((one) => [one.name, one.priority])).toEqual([
      ["third", 3],
      ["other", 2],
    ]);
  });

  test("a crosscheck alias that is not in the allowlist is a problem", async () => {
    await scratch.writeProject(
      JSON.stringify({
        ...allow({ light: "acme/falcon-mini" }),
        crosscheck: ["ghost"],
        profiles: { judged: { effort: "high", crosscheck: { effort: "high" }, match: "w" } },
      }),
    );
    const out = at(await call(scratch.projectDir(), {}, listOf(FAMILIES)), "problems");
    expect(out.problems).toContain('crosscheck: "ghost" is not a model in models');
    expect(out.models?.map((one) => one.name)).toEqual(["light"]);
    expect(out.crosscheck).toBeUndefined();
  });

  test("an empty crosscheck list leaves a declared second opinion unavailable", async () => {
    await scratch.writeProject(
      JSON.stringify({
        ...allow({ light: "acme/falcon-mini", other: "acme/falcon-max" }),
        crosscheck: [],
        profiles: { judged: { effort: "high", crosscheck: { effort: "high" }, match: "w" } },
      }),
    );
    const out = at(await call(scratch.projectDir(), {}, listOf(FAMILIES)), "resolved");
    expect(out.profiles[0]?.crosscheck).toBeUndefined();
    expect(out.profiles[0]?.crosscheckProblem).toContain("crosscheck list is empty");
  });

  test("a ref the catalogue does not have is a problem that names its key", async () => {
    await scratch.writeProject(JSON.stringify({ ...allow({ ghost: "acme/falcon-ghost" }) }));
    const out = at(await call(scratch.projectDir()), "problems");

    expect(out.problems).toContain("models.ghost");
  });

  test("problems from reading and from checking arrive together, one per line", async () => {
    await scratch.writeProject("{ broken");
    await scratch.writeGlobal(JSON.stringify({ ...allow({ ghost: "acme/falcon-ghost" }) }));
    const out = at(await call(scratch.projectDir()), "problems");
    const lines = out.problems.split("\n");

    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain(`${scratch.projectDir()}/spectre.json`);
    expect(lines[1]).toContain("models.ghost");
  });

  test("a config with no models at all is a problem, not a silent empty table", async () => {
    await scratch.writeProject(JSON.stringify({ ...allow({}) }));
    const out = at(await call(scratch.projectDir()), "problems");

    expect(out.problems).toContain("models is empty");
  });

  test("no config at all asks for setup and puts the starter set on the table", async () => {
    const out = at(await call(scratch.projectDir()), "setup");

    expect(out.provider).toBe("opencode-go");
    expect(out.profiles.map((one) => one.name)).toEqual([
      "mechanical",
      "search",
      "worker",
      "judgment",
      "thinking",
      "deep",
      "refactor",
    ]);
    expect(out.models.length).toBeGreaterThan(0);
    expect(out.source).toBe(`${scratch.projectDir()}/spectre.json`);
    expect(await Bun.file(out.source).exists()).toBe(false);
  });

  test("declining is written down, and the next call does not ask again", async () => {
    expect(at(await call(scratch.projectDir()), "setup").status).toBe("setup");

    const declined = at(await call(scratch.projectDir(), { setup: "declined" }), "declined");
    expect(declined.source).toBe(`${scratch.projectDir()}/spectre.json`);
    expect(await Bun.file(declined.source).json()).toEqual({ setup: "declined" });

    const again = at(await call(scratch.projectDir()), "declined");
    expect(again.source).toBe(declined.source);
  });

  test("a lone global decline answers, and a project config overrides it", async () => {
    await scratch.writeGlobal(JSON.stringify({ setup: "declined" }));
    const declined = at(await call(scratch.projectDir()), "declined");
    expect(declined.source).toBe(`${scratch.globalDir()}/spectre.json`);

    await scratch.writeProject(good);
    const out = at(await call(scratch.projectDir()), "resolved");
    expect(out.sources).toHaveLength(2);
  });

  test("accepting writes the starter set and resolves it", async () => {
    const starter = (await Bun.file(
      join(import.meta.dir, "../../spectre.default.json"),
    ).json()) as {
      models: Record<string, string>;
    };
    const catalogue = Object.values(starter.models).map((ref) => {
      const cut = ref.indexOf("/");
      return {
        providerID: ref.slice(0, cut),
        id: ref.slice(cut + 1),
        family: ref.slice(cut + 1),
        variants: ["low", "medium", "high", "xhigh", "max"].map((id) => ({ id })),
      };
    });

    const out = at(
      await call(scratch.projectDir(), { setup: "accepted" }, listOf(catalogue)),
      "resolved",
    );

    expect(out.sources).toEqual([`${scratch.projectDir()}/spectre.json`]);
    expect(out.models.map((one) => one.name)).toEqual(["minimax", "muse", "kimi"]);
    expect(out.profiles.map((one) => one.name)).toEqual([
      "mechanical",
      "search",
      "worker",
      "judgment",
      "thinking",
      "deep",
      "refactor",
    ]);
    expect(out.profiles[0]?.model.ref.startsWith("opencode-go/")).toBe(true);
    expect(await Bun.file(`${scratch.projectDir()}/spectre.json`).exists()).toBe(true);
  });

  test("a read-only call does not assert write permission", async () => {
    await scratch.writeProject(good);
    let asserted = 0;
    const out = at(
      await call(scratch.projectDir(), {}, undefined, undefined, {
        assert: () => {
          asserted += 1;
          return Effect.void;
        },
      }),
      "resolved",
    );

    expect(out.status).toBe("resolved");
    expect(asserted).toBe(0);
  });

  test("the main worktree wins unless the host reports the file dirty", async () => {
    const mainDir = `${scratch.projectDir()}-host-main`;
    const linkedDir = `${scratch.projectDir()}-host-wt`;
    const mainConfig = JSON.stringify({
      ...allow({ main: "acme/falcon-mini" }),
      profiles: { explorer: { effort: "high", match: "w" } },
    });
    const linkedConfig = JSON.stringify({
      ...allow({ linked: "acme/falcon-mini" }),
      profiles: { explorer: { effort: "high", match: "w" } },
    });
    await Bun.write(`${mainDir}/spectre.json`, mainConfig);
    await Bun.write(`${linkedDir}/spectre.json`, linkedConfig);
    await Bun.write(`${linkedDir}/.git`, "gitdir: nowhere\n");

    const hostCall = async (dirty: boolean) => {
      const base = context(linkedDir, undefined, { ses_project: linkedDir });
      const ctx = {
        ...base,
        location: {
          ...base.location,
          project: { ...base.location.project, canonical: mainDir },
        },
        vcs: {
          status: () =>
            Effect.succeed({
              location: {},
              data: dirty
                ? [{ file: "spectre.json", additions: 1, deletions: 0, status: "modified" }]
                : [],
            }),
        },
      };
      const run = routing(ctx as unknown as typeof base).execute as unknown as (
        given: { readonly profile?: string },
        context: { readonly sessionID: string; readonly agent: string },
      ) => Effect.Effect<{ output: Page }>;
      return (
        await Effect.runPromise(
          run({ profile: "explorer" }, { sessionID: "ses_project", agent: "build" }),
        )
      ).output;
    };

    expect(at(await hostCall(false), "resolved").sources).toEqual([`${mainDir}/spectre.json`]);
    expect(at(await hostCall(true), "resolved").sources).toEqual([`${linkedDir}/spectre.json`]);
  });

  test("a host status scoped to the plugin instance never flips a moved session to the committed file", async () => {
    const mainDir = `${scratch.projectDir()}-moved-main`;
    const linkedDir = `${scratch.projectDir()}-moved-wt`;
    const mainConfig = JSON.stringify({
      ...allow({ main: "acme/falcon-mini" }),
      profiles: { explorer: { effort: "high", match: "w" } },
    });
    const linkedConfig = JSON.stringify({
      ...allow({ linked: "acme/falcon-mini" }),
      profiles: { explorer: { effort: "high", match: "w" } },
    });
    await Bun.write(`${mainDir}/spectre.json`, mainConfig);
    await Bun.write(`${linkedDir}/spectre.json`, linkedConfig);
    await Bun.write(`${linkedDir}/.git`, "gitdir: nowhere\n");

    // The plugin instance still lives at the main worktree, so the host reports
    // the main worktree's dirty spectre.json. The session has moved into the
    // linked worktree, whose committed file is clean. The session configuration
    // (main) must win, and the answer must say the committed file was passed over.
    const base = context(mainDir, undefined, { ses_project: linkedDir });
    const ctx = {
      ...base,
      vcs: {
        status: () =>
          Effect.succeed({
            location: {},
            data: [{ file: "spectre.json", additions: 1, deletions: 0, status: "modified" }],
          }),
      },
    };
    const run = routing(ctx as unknown as typeof base).execute as unknown as (
      given: { readonly profile?: string },
      context: { readonly sessionID: string; readonly agent: string },
    ) => Effect.Effect<{ output: Page }>;
    const out = at(
      (
        await Effect.runPromise(
          run({ profile: "explorer" }, { sessionID: "ses_project", agent: "build" }),
        )
      ).output,
      "resolved",
    );
    expect(out.sources).toEqual([`${mainDir}/spectre.json`]);
    expect((out.warnings ?? []).join("\n")).toContain(`${linkedDir}/spectre.json`);
  });

  test("a denied setup assert fails before the file is written", async () => {
    const seen: Array<AssertInput> = [];
    const failure = await call(scratch.projectDir(), { setup: "accepted" }, undefined, undefined, {
      assert: (input) => {
        seen.push(input);
        return Effect.fail(new Tool.Error({ message: "denied" }));
      },
    }).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(Tool.Error);
    expect(seen[0]?.action).toBe("edit");
    expect(seen[0]?.sessionID).toBe("ses_project");
    expect(seen[0]?.agent).toBe("build");
    expect(seen[0]?.resources).toEqual([`${scratch.projectDir()}/spectre.json`]);
    expect(await Bun.file(`${scratch.projectDir()}/spectre.json`).exists()).toBe(false);
  });

  test("a setup write the filesystem refuses fails as a Tool.Error", async () => {
    const directory = `${scratch.projectDir()}-readonly`;
    await Bun.$`mkdir -p ${directory}`;
    await Bun.$`chmod 500 ${directory}`;
    try {
      const failure = await call(directory, { setup: "accepted" }).catch((error: unknown) => error);

      expect(failure).toBeInstanceOf(Tool.Error);
      expect(await Bun.file(`${directory}/spectre.json`).exists()).toBe(false);
    } finally {
      await Bun.$`chmod 700 ${directory}`;
    }
  });

  test("a config that configures models without profiles falls back to the default profiles", async () => {
    await scratch.writeProject(JSON.stringify({ ...allow({ light: "acme/falcon-mini" }) }));
    const out = at(await call(scratch.projectDir()), "resolved");

    expect(out.profiles.map((one) => one.name)).toEqual([
      "mechanical",
      "search",
      "worker",
      "judgment",
      "refactor",
    ]);
    expect(out.profiles[0]?.model.ref).toBe("acme/falcon-mini#high");
  });

  test("the setup answer is refused when routing is already configured", async () => {
    await scratch.writeProject(good);
    const out = at(await call(scratch.projectDir(), { setup: "declined" }), "problems");

    expect(out.problems).toContain("already configured");
    expect(await Bun.file(`${scratch.projectDir()}/spectre.json`).json()).toEqual(JSON.parse(good));
  });

  test("naming one profile returns that row, and says it was asked for", async () => {
    await scratch.writeProject(
      JSON.stringify({
        ...allow({ light: "acme/falcon-mini" }),
        profiles: {
          explorer: { effort: "high", match: "w" },
          reviewer: { effort: "high", match: "w" },
        },
      }),
    );
    const out = at(await call(scratch.projectDir(), { profile: "reviewer" }), "resolved");

    expect(out.profiles.map((one) => one.name)).toEqual(["reviewer"]);
    expect(out.asked).toEqual(["reviewer"]);
  });

  test("naming a profile that does not exist fails closed and names the missing definition", async () => {
    await scratch.writeProject(good);
    const failure = await callFailure(scratch.projectDir(), { profile: "nope" });

    expect(failure).toBeInstanceOf(Tool.Error);
    expect((failure as Error).message).toContain("nope");
    expect((failure as Error).message).toContain("no profile");
  });

  test("a catalogue that cannot be read is reported, and no model is claimed checked", async () => {
    await scratch.writeProject(good);
    const out = at(await call(scratch.projectDir(), {}, () => Effect.fail("boom")), "problems");

    expect(out.problems).toContain("catalogue could not be read");
  });

  test("a judge that answers names the profile, and the row still carries the resolved model", async () => {
    await scratch.writeProject(judged);
    const out = at(
      await call(scratch.projectDir(), { task: EXPLORE }, undefined, undefined, {
        decide: answers,
      }),
      "resolved",
    );

    expect(out.judge).toMatchObject({ status: "used", profile: "explorer" });
    // The judge names no model, so the ref is the one a call with no judge
    // returns.
    expect(out.profiles[0]?.model.ref).toBe("acme/falcon-mini#high");
    expect(out.profiles.map((one) => one.name)).toEqual(["explorer", "designer"]);
    if (out.judge.status === "used") expect(out.judge.confidence).toBe(0.82);
  });

  test("the judge's answer carries no model", async () => {
    await scratch.writeProject(judged);
    const out = at(
      await call(scratch.projectDir(), { task: EXPLORE }, undefined, undefined, {
        decide: answers,
      }),
      "resolved",
    );

    // The design rule: the judge picks a profile and the resolver picks the
    // model. A later arm cannot add a model here without this test failing.
    expect(Object.keys(out.judge).sort()).toEqual([
      "alternatives",
      "confidence",
      "profile",
      "status",
    ]);
  });

  test("a config naming the removed lexical arm is a problem, not a silent fallback", async () => {
    await scratch.writeProject(withJudge({ kind: "lexical" }));
    const out = at(await call(scratch.projectDir(), { task: EXPLORE }), "problems");

    expect(out.problems).toContain("judge.kind");
  });

  test("a jev answer carries its runner-ups beside the profile it named", async () => {
    await scratch.writeProject(withJudge({ kind: "jev", model: "acme/jev-1" }));
    const out = at(
      await call(scratch.projectDir(), { task: EXPLORE }, undefined, undefined, {
        decide: () =>
          Effect.succeed({
            answers: [
              {
                name: "profile",
                type: "choice",
                choice: "explorer",
                probabilities: [
                  { value: "explorer", probability: 0.82 },
                  { value: "designer", probability: 0.11 },
                ],
              },
            ],
          }),
      }),
      "resolved",
    );

    // Above the play-safe threshold, so the answer names the profile it spent
    // and the readings it did not take.
    expect(out.judge).toMatchObject({
      status: "used",
      profile: "explorer",
      confidence: 0.82,
      alternatives: [{ profile: "designer", probability: 0.11 }],
    });
  });

  test("a judge below the play-safe threshold spends the profile one rung higher", async () => {
    await scratch.writeProject(judged);
    const out = at(
      await call(scratch.projectDir(), { task: EXPLORE }, listOf(ESCALATION_LADDER), undefined, {
        decide: answersWith(0.4),
      }),
      "resolved",
    );

    const row = out.profiles.find((one) => one.name === "explorer");
    expect(row?.model.rung).toBe("xhigh");
    expect(row?.effort).toBe("xhigh");
    expect(out.judge).toMatchObject({
      status: "used",
      profile: "explorer",
      confidence: 0.4,
      escalated: true,
      effort: "xhigh",
    });
  });

  test("a judge below the threshold keeps the original row when nothing is above it", async () => {
    await scratch.writeProject(atCeiling);
    const out = at(
      await call(scratch.projectDir(), { task: EXPLORE }, listOf(ESCALATION_LADDER), undefined, {
        decide: answersWith(0.4),
      }),
      "resolved",
    );

    const row = out.profiles.find((one) => one.name === "explorer");
    expect(row?.model.rung).toBe("max");
    expect(row?.effort).toBe("max");
    expect(out.judge).toEqual({
      status: "used",
      profile: "explorer",
      confidence: 0.4,
      alternatives: [{ profile: "designer", probability: 0.11 }],
    });
  });

  test("a judge that cannot answer fails closed with the arm's reason", async () => {
    await scratch.writeProject(withJudge({ kind: "jev", model: "acme/jev-1" }));
    const failure = await callFailure(scratch.projectDir(), { task: EXPLORE });

    expect(failure).toBeInstanceOf(Tool.Error);
    expect((failure as Error).message).toContain("judge failed");
    expect((failure as Error).message).toContain("Model not found");
  });

  test("a judge that dies fails closed and names the crash", async () => {
    await scratch.writeProject(withJudge({ kind: "jev", model: "acme/jev-1" }));
    const failure = await callFailure(
      scratch.projectDir(),
      { task: EXPLORE },
      {
        decide: () => Effect.die(new Error("the host crashed")),
      },
    );

    expect(failure).toBeInstanceOf(Tool.Error);
    expect((failure as Error).message).toContain("judge failed");
    expect((failure as Error).message).toContain("the host crashed");
  });

  test("a config with no judge routes the task through the session LLM", async () => {
    await scratch.writeProject(good);
    const seen: Array<string> = [];
    const out = at(
      await call(scratch.projectDir(), { task: "read one named file" }, undefined, undefined, {
        generate: ({ sessionID, prompt }) => {
          seen.push(`${sessionID}:${prompt}`);
          return Effect.succeed({ text: "explorer" });
        },
      }),
      "resolved",
    );

    expect(seen).toHaveLength(1);
    expect(seen[0]).toContain("ses_project:");
    expect(seen[0]).toContain("read one named file");
    expect(seen[0]).toContain("one named file");
    expect(seen[0]).toContain("none");
    expect(out.judge).toMatchObject({ status: "used", profile: "explorer" });
    if (out.judge.status === "used") expect(out.judge.confidence).toBeUndefined();
    expect(out.profiles.map((one) => one.name)).toEqual(["explorer"]);
  });

  test("a judge config with no model uses the session LLM instead of synthesizing a JEV model", async () => {
    await scratch.writeProject(withJudge({ kind: "jev" }));
    const seen: Array<string> = [];
    const out = at(
      await call(scratch.projectDir(), { task: EXPLORE }, undefined, undefined, {
        decide: () => {
          seen.push("decisions");
          return Effect.succeed({ answers: [] });
        },
        generate: ({ prompt }) => {
          seen.push(prompt);
          return Effect.succeed({ text: "explorer" });
        },
      }),
      "resolved",
    );

    expect(seen).toHaveLength(1);
    expect(seen[0]).toContain("explorer");
    expect(out.judge).toMatchObject({ status: "used", profile: "explorer" });
    if (out.judge.status === "used") expect(out.judge.confidence).toBeUndefined();
  });

  test("a session judge answer of none fails closed as an unroutable task", async () => {
    await scratch.writeProject(good);
    const failure = await callFailure(
      scratch.projectDir(),
      { task: "hello" },
      { generate: () => Effect.succeed({ text: "none" }) },
    );

    expect(failure).toBeInstanceOf(Tool.Error);
    expect((failure as Error).message).toContain("Unroutable task");
  });

  test("a session judge answer naming no configured profile fails closed as unroutable", async () => {
    await scratch.writeProject(good);
    const failure = await callFailure(
      scratch.projectDir(),
      { task: EXPLORE },
      { generate: () => Effect.succeed({ text: "ghost" }) },
    );

    expect(failure).toBeInstanceOf(Tool.Error);
    expect((failure as Error).message).toContain("Unroutable task");
    expect((failure as Error).message).toContain("ghost");
  });

  test("a malformed session judge answer fails closed as a judge failure", async () => {
    await scratch.writeProject(good);
    const failure = await callFailure(
      scratch.projectDir(),
      { task: EXPLORE },
      { generate: () => Effect.succeed({ text: "explorer because it fits" }) },
    );

    expect(failure).toBeInstanceOf(Tool.Error);
    expect((failure as Error).message).toContain("judge failed");
  });

  test("a config with no match text is a configuration problem when a task needs judging", async () => {
    await scratch.writeProject(
      JSON.stringify({
        ...allow({ light: "acme/falcon-mini" }),
        profiles: { explorer: { effort: "high" } },
      }),
    );
    const out = at(await call(scratch.projectDir(), { task: EXPLORE }), "problems");

    expect(out.problems).toContain("match");
  });

  test("a call with neither a task nor a profile fails closed", async () => {
    await scratch.writeProject(judged);
    const failure = await callFailure(scratch.projectDir(), {});

    expect(failure).toBeInstanceOf(Tool.Error);
    expect((failure as Error).message).toContain("No task or profile");
  });

  test("a named profile is the choice, so the judge is not asked", async () => {
    await scratch.writeProject(judged);
    const out = at(
      await call(scratch.projectDir(), { profile: "designer", task: EXPLORE }),
      "resolved",
    );

    expect(out.judge.status).toBe("skipped");
    if (out.judge.status === "skipped") expect(out.judge.reason).toContain("names a profile");
    expect(out.profiles.map((one) => one.name)).toEqual(["designer"]);
  });

  test("an unconfigured directory with a session model resolves all 7 default profiles with clamped efforts and no crosscheck", async () => {
    const dir = scratch.projectDir();
    const out = at(
      await call(dir, {}, undefined, {
        id: "ses_project",
        sessions: {
          ses_project: {
            directory: dir,
            model: { providerID: "acme", id: "falcon-mini", variant: "none" },
          },
        },
      }),
      "resolved",
    );

    expect(out.profiles.map((one) => one.name)).toEqual([
      "mechanical",
      "search",
      "worker",
      "judgment",
      "thinking",
      "deep",
      "refactor",
    ]);
    const thinking = out.profiles.find((one) => one.name === "thinking");
    const deep = out.profiles.find((one) => one.name === "deep");
    expect(thinking?.model.ref).toBe("acme/falcon-mini#high");
    expect(deep?.model.ref).toBe("acme/falcon-mini#high");
    expect(out.profiles.every((one) => one.crosscheck === undefined)).toBe(true);
    expect(out.models).toMatchObject([
      {
        name: "falcon-mini",
        model: "acme/falcon-mini",
        priority: 1,
        rungs: ["none", "high"],
      },
    ]);
    expect(out.crosscheck).toEqual([]);
    expect(out.sources).toEqual([]);
    expect(out.warnings?.[0]).toContain("No spectre.json found");
  });

  test("an unconfigured directory with a floor session model resolves all 7 default profiles without a rung", async () => {
    const dir = scratch.projectDir();
    const out = at(
      await call(dir, {}, undefined, {
        id: "ses_project",
        sessions: {
          ses_project: {
            directory: dir,
            model: { providerID: "opencode", id: "gpt-5" },
          },
        },
      }),
      "resolved",
    );

    expect(out.profiles.map((one) => one.name)).toEqual([
      "mechanical",
      "search",
      "worker",
      "judgment",
      "thinking",
      "deep",
      "refactor",
    ]);
    for (const row of out.profiles) {
      expect(row.model.ref).toBe("opencode/gpt-5");
      expect(row.model.rung).toBeUndefined();
      expect(row.crosscheck).toBeUndefined();
    }
    expect(out.sources).toEqual([]);
    expect(out.warnings?.[0]).toContain("No spectre.json found");
  });

  test("an unconfigured directory with no session model uses ctx.model.default when available", async () => {
    const dir = scratch.projectDir();
    const out = at(
      await call(dir, { profile: "worker" }, undefined, {
        id: "ses_project",
        sessions: { ses_project: dir },
        defaultModel: { providerID: "acme", id: "falcon-mini" },
      }),
      "resolved",
    );

    expect(out.asked).toEqual(["worker"]);
    expect(out.profiles).toHaveLength(1);
    expect(out.profiles[0]?.model.ref).toBe("acme/falcon-mini#high");
    expect(out.warnings?.[0]).toContain("No spectre.json found");
  });

  test("a config with empty models resolves configured profiles on the main session model when one is available", async () => {
    const dir = scratch.projectDir();
    await scratch.writeProject(
      JSON.stringify({
        provider: "acme",
        models: {},
        priority: [],
        crosscheck: [],
        profiles: {
          worker: { effort: "high", crosscheck: { effort: "high" }, match: "carry out edits" },
          deep: { effort: "max", crosscheck: { effort: "max" }, match: "architecture" },
        },
      }),
    );

    const out = at(
      await call(dir, {}, undefined, {
        id: "ses_project",
        sessions: {
          ses_project: {
            directory: dir,
            model: { providerID: "acme", id: "falcon-mini" },
          },
        },
      }),
      "resolved",
    );

    expect(out.sources).toEqual([`${dir}/spectre.json`]);
    expect(out.profiles.map((one) => [one.name, one.model.ref, one.crosscheck])).toEqual([
      ["worker", "acme/falcon-mini#high", undefined],
      ["deep", "acme/falcon-mini#high", undefined],
    ]);
    expect(out.warnings?.[0]).toContain("No models configured in");
  });

  test("a config whose models belong to an unavailable provider falls back to the main session model", async () => {
    const dir = scratch.projectDir();
    await scratch.writeProject(
      JSON.stringify({
        provider: "opencode-go",
        models: { beam: "opencode-go/beam-free" },
        priority: ["beam"],
        profiles: {
          mechanical: { effort: "low", model: "beam", match: "one command" },
          deep: { effort: "max", crosscheck: { effort: "max" }, match: "architecture" },
        },
      }),
    );

    const out = at(
      await call(dir, {}, listOf(LADDERS), {
        id: "ses_child",
        sessions: {
          ses_main: {
            directory: dir,
            model: { providerID: "acme", id: "falcon-mini" },
          },
          ses_child: {
            directory: dir,
            parentID: "ses_main",
            model: { providerID: "acme", id: "falcon-low" },
          },
        },
      }),
      "resolved",
    );

    expect(out.profiles.map((one) => [one.name, one.model.ref])).toEqual([
      ["mechanical", "acme/falcon-mini#high"],
      ["deep", "acme/falcon-mini#high"],
    ]);
    expect(out.warnings?.[0]).toContain("are available in this session");
  });

  test("an invalid variant on an available model stays a problem even when the session has a model", async () => {
    const dir = scratch.projectDir();
    await scratch.writeProject(
      JSON.stringify({
        ...allow({ light: "acme/falcon-mini#bogus" }),
        profiles: { worker: { effort: "high", match: "w" } },
      }),
    );

    const out = at(
      await call(dir, {}, listOf(LADDERS), {
        id: "ses_project",
        sessions: {
          ses_project: {
            directory: dir,
            model: { providerID: "acme", id: "falcon-mini" },
          },
        },
      }),
      "problems",
    );

    expect(out.problems).toContain("models.light");
  });

  test("omitted agent defaults mechanical, search, and worker to operator and others to spectre, while explicit agent overrides", async () => {
    await scratch.writeProject(
      JSON.stringify({
        ...allow({ light: "acme/falcon-mini" }),
        profiles: {
          mechanical: { effort: "none", match: "one command" },
          search: { effort: "high", match: "find symbols" },
          worker: { effort: "high", match: "carry out edits" },
          judgment: { effort: "high", match: "choose design" },
          thinking: { effort: "high", match: "prove invariant" },
          deep: { effort: "high", match: "architecture" },
          refactor: { effort: "high", match: "restructure" },
        },
      }),
    );

    const out = at(await call(scratch.projectDir()), "resolved");
    expect(Object.fromEntries(out.profiles.map((one) => [one.name, one.agent]))).toEqual({
      mechanical: "operator",
      search: "operator",
      worker: "operator",
      judgment: "spectre",
      thinking: "spectre",
      deep: "spectre",
      refactor: "spectre",
    });

    await scratch.writeProject(
      JSON.stringify({
        ...allow({ light: "acme/falcon-mini" }),
        profiles: {
          worker: { effort: "high", agent: "spectre", match: "carry out edits" },
        },
      }),
    );
    const overridden = at(await call(scratch.projectDir()), "resolved");
    expect(overridden.profiles[0]?.agent).toBe("spectre");
  });
});
