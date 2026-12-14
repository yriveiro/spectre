import { describe, expect, test } from "bun:test";
import { Effect } from "effect";
import { Process } from "#tools/process";
import { decode, load, loadProject } from "../../tools/definitions/routing/load";
import { writePath } from "../../tools/definitions/routing/locate";
import { DEFAULT_PROFILES } from "../../tools/definitions/routing/types";
import { useScratch } from "./fixture";

const scratch = useScratch();
const run = (directory: string) =>
  Effect.runPromise(load(directory).pipe(Effect.provide(Process.layer)));

describe("load", () => {
  test("the repository's own spectre.json decodes", async () => {
    const path = `${process.cwd()}/spectre.json`;
    const text = await Bun.file(path).text();
    const found = decode(path, text);
    expect(found.problem).toBeUndefined();
  });

  test("no config anywhere is an empty table, not a failure", async () => {
    const found = await run(scratch.projectDir());
    expect(found.sources).toEqual([]);
    expect(found.paths).toEqual([]);
    expect(found.problems).toEqual([]);
    expect(found.tables.models).toEqual({});
  });

  test("a valid file is read and its path is a source", async () => {
    await scratch.writeProject(
      JSON.stringify({
        models: { light: "acme/falcon-mini" },
        profiles: { explorer: { model: "light", why: "one named file" } },
      }),
    );
    const found = await run(scratch.projectDir());
    expect(found.problems).toEqual([]);
    expect(found.sources).toEqual([`${scratch.projectDir()}/spectre.json`]);
    expect(found.tables.models).toEqual({ light: "acme/falcon-mini" });
    expect(found.tables.profiles.explorer).toEqual({
      model: ["light"],
      why: "one named file",
    });
  });

  test("the canonical name is read and is the source", async () => {
    await Bun.write(
      `${scratch.projectDir()}/spectre.json`,
      JSON.stringify({ models: { light: "acme/falcon-mini" } }),
    );
    const found = await run(scratch.projectDir());
    expect(found.problems).toEqual([]);
    expect(found.sources).toEqual([`${scratch.projectDir()}/spectre.json`]);
    expect(found.tables.models).toEqual({ light: "acme/falcon-mini" });
  });

  test("one file per directory: the canonical file wins and the legacy one is ignored", async () => {
    await Bun.write(
      `${scratch.projectDir()}/spectre.json`,
      JSON.stringify({ models: { light: "acme/falcon-mini" } }),
    );
    await scratch.writeProject(
      JSON.stringify({ models: { heavy: "opencode/gpt-5" } }),
      "spectre.jsonc",
    );
    const found = await run(scratch.projectDir());
    expect(found.sources).toEqual([`${scratch.projectDir()}/spectre.json`]);
    expect(found.tables.models).toEqual({ light: "acme/falcon-mini" });
  });

  test("the same rule holds in the global directory", async () => {
    await Bun.write(
      `${scratch.globalDir()}/spectre.json`,
      JSON.stringify({ models: { light: "acme/falcon-mini" } }),
    );
    await scratch.writeGlobal(
      JSON.stringify({ models: { heavy: "opencode/gpt-5" } }),
      "spectre.jsonc",
    );
    const found = await run(scratch.projectDir());
    expect(found.sources).toEqual([`${scratch.globalDir()}/spectre.json`]);
    expect(found.tables.models).toEqual({ light: "acme/falcon-mini" });
  });

  test("a broken canonical file does not fall back to the legacy one beside it", async () => {
    await Bun.write(`${scratch.projectDir()}/spectre.json`, "{ broken");
    await scratch.writeProject(
      JSON.stringify({ models: { light: "acme/falcon-mini" } }),
      "spectre.jsonc",
    );
    const found = await run(scratch.projectDir());
    expect(found.problems).toHaveLength(1);
    expect(found.problems[0]).toContain(`${scratch.projectDir()}/spectre.json`);
    expect(found.paths).toEqual([`${scratch.projectDir()}/spectre.json`]);
    expect(found.tables.models).toEqual({});
  });

  test("a spectre.jsonc with comments still reads, so an existing setup keeps working", async () => {
    await scratch.writeProject(
      [
        "{",
        "  // the page has not rewritten this file yet",
        '  "models": { "light": "acme/falcon-mini" }, /* one model */',
        '  "profiles": { "explorer": { "model": "light", "why": "w" } }',
        "}",
      ].join("\n"),
      "spectre.jsonc",
    );
    const found = await run(scratch.projectDir());
    expect(found.problems).toEqual([]);
    expect(found.tables.models).toEqual({ light: "acme/falcon-mini" });
    expect(found.tables.profiles.explorer?.model).toEqual(["light"]);
  });

  test("$schema is accepted", async () => {
    await scratch.writeProject(
      JSON.stringify({ $schema: "https://opencode.ai/config.json", models: {} }),
    );
    expect((await run(scratch.projectDir())).problems).toEqual([]);
  });

  test("an unknown top-level key is rejected and named", async () => {
    await scratch.writeProject(JSON.stringify({ models: {}, arena: {} }));
    const found = await run(scratch.projectDir());
    expect(found.problems).toHaveLength(1);
    expect(found.problems[0]).toContain("arena");
    expect(found.sources).toEqual([]);
  });

  test("an unknown key inside a profile names the whole path", async () => {
    await scratch.writeProject(
      JSON.stringify({
        profiles: { p: { model: "light", why: "w", extra: 1 } },
      }),
    );
    const found = await run(scratch.projectDir());
    expect(found.problems[0]).toContain("profiles.p.extra");
  });

  test("a profile without a rationale decodes, because the rationale is optional", async () => {
    await scratch.writeProject(JSON.stringify({ profiles: { p: { model: "light" } } }));
    expect((await run(scratch.projectDir())).problems).toEqual([]);
  });

  test("a profile without a model decodes, because the effort carries the requirement", async () => {
    await scratch.writeProject(
      JSON.stringify({ profiles: { p: { effort: "high", match: "Use when exploring." } } }),
    );
    const found = await run(scratch.projectDir());
    expect(found.problems).toEqual([]);
    expect(found.tables.profiles.p).toEqual({ effort: "high", match: "Use when exploring." });
  });

  test("a value of the wrong type names the value", async () => {
    await scratch.writeProject(JSON.stringify({ models: { light: 5 } }));
    expect((await run(scratch.projectDir())).problems[0]).toContain("models.light");
  });

  test("a broken document reports the file and not a position", async () => {
    await scratch.writeProject("{ this is not json");
    const found = await run(scratch.projectDir());
    expect(found.problems).toHaveLength(1);
    expect(found.problems[0]).toContain(`${scratch.projectDir()}/spectre.json`);
  });

  test("both files are read, lowest precedence first", async () => {
    await scratch.writeGlobal(
      JSON.stringify({
        models: { light: "acme/falcon-mini", balanced: "acme/other" },
      }),
    );
    await scratch.writeProject(JSON.stringify({ models: { heavy: "opencode/gpt-5" } }));
    const found = await run(scratch.projectDir());
    expect(found.sources).toHaveLength(2);
    expect(found.sources[0]).toContain("global");
    expect(Object.keys(found.tables.models).sort()).toEqual(["balanced", "heavy", "light"]);
  });

  test("a later entry replaces the earlier one whole", async () => {
    await scratch.writeGlobal(JSON.stringify({ models: { light: "acme/falcon-mini#high" } }));
    await scratch.writeProject(JSON.stringify({ models: { light: "opencode/gpt-5" } }));
    expect((await run(scratch.projectDir())).tables.models).toEqual({
      light: "opencode/gpt-5",
    });
  });

  test("null removes an inherited model, and a profile that needs it says so", async () => {
    await scratch.writeGlobal(
      JSON.stringify({
        models: { light: "acme/falcon-mini" },
        profiles: { explorer: { model: "light", why: "w" } },
      }),
    );
    await scratch.writeProject(JSON.stringify({ models: { light: null } }));
    const found = await run(scratch.projectDir());
    expect(found.tables.models).toEqual({});
    expect(found.problems).toEqual([]);
    expect(found.tables.profiles.explorer).toEqual({ model: ["light"], why: "w" });
  });

  test("null removes an inherited profile", async () => {
    await scratch.writeGlobal(
      JSON.stringify({ profiles: { explorer: { model: "light", why: "w" } } }),
    );
    await scratch.writeProject(JSON.stringify({ profiles: { explorer: null } }));
    expect((await run(scratch.projectDir())).tables.profiles).toEqual({});
  });

  test("a profile listing several models keeps them all, in order", async () => {
    await scratch.writeProject(
      JSON.stringify({
        models: { a: "acme/falcon-mini", b: "acme/falcon-max" },
        profiles: { refactor: { model: ["b", "a"], why: "w" } },
      }),
    );
    expect((await run(scratch.projectDir())).tables.profiles.refactor?.model).toEqual(["b", "a"]);
  });

  test("a broken project file still yields the global tables", async () => {
    await scratch.writeGlobal(JSON.stringify({ models: { light: "acme/falcon-mini" } }));
    await scratch.writeProject("{ broken");
    const found = await run(scratch.projectDir());
    expect(found.problems).toHaveLength(1);
    expect(found.sources).toHaveLength(1);
    expect(found.tables.models).toEqual({ light: "acme/falcon-mini" });
  });
});

describe("the provider", () => {
  test("a provider in the file is carried into the tables", async () => {
    await scratch.writeProject(
      JSON.stringify({ provider: "opencode-go", models: { light: "acme/falcon-mini" } }),
    );
    expect((await run(scratch.projectDir())).tables.provider).toBe("opencode-go");
  });

  test("the provider is absent when no file names one", async () => {
    await scratch.writeProject(JSON.stringify({ models: { light: "acme/falcon-mini" } }));
    expect((await run(scratch.projectDir())).tables.provider).toBeUndefined();
  });

  test("a later file replaces the provider whole", async () => {
    await scratch.writeGlobal(JSON.stringify({ provider: "opencode-go" }));
    await scratch.writeProject(JSON.stringify({ provider: "acme" }));
    expect((await run(scratch.projectDir())).tables.provider).toBe("acme");
  });

  test("a key nobody wrote leaves the earlier provider standing", async () => {
    await scratch.writeGlobal(JSON.stringify({ provider: "opencode-go" }));
    await scratch.writeProject(JSON.stringify({ models: { light: "acme/falcon-mini" } }));
    expect((await run(scratch.projectDir())).tables.provider).toBe("opencode-go");
  });
});

describe("the priority order", () => {
  test("a file's priority is carried into the tables", async () => {
    await scratch.writeProject(
      JSON.stringify({ models: { a: "acme/falcon-mini" }, priority: ["a"] }),
    );
    const found = await run(scratch.projectDir());
    expect(found.tables.priority).toEqual(["a"]);
  });

  test("a later file replaces the order whole", async () => {
    await scratch.writeGlobal(
      JSON.stringify({
        models: { a: "acme/falcon-mini", b: "acme/falcon-max" },
        priority: ["a", "b"],
      }),
    );
    await scratch.writeProject(JSON.stringify({ priority: ["b", "a"] }));
    const found = await run(scratch.projectDir());
    expect(found.tables.priority).toEqual(["b", "a"]);
  });

  test("a key nobody wrote leaves the earlier order standing", async () => {
    await scratch.writeGlobal(
      JSON.stringify({ models: { a: "acme/falcon-mini" }, priority: ["a"] }),
    );
    await scratch.writeProject(JSON.stringify({ provider: "opencode-go" }));
    const found = await run(scratch.projectDir());
    expect(found.tables.priority).toEqual(["a"]);
  });

  test("a file's crosscheck list is carried into the tables", async () => {
    await scratch.writeProject(
      JSON.stringify({
        models: { a: "acme/falcon-mini", b: "acme/falcon-max" },
        priority: ["a", "b"],
        crosscheck: ["b"],
      }),
    );
    const found = await run(scratch.projectDir());
    expect(found.tables.crosscheck).toEqual(["b"]);
  });

  test("a later file replaces the crosscheck list whole", async () => {
    await scratch.writeGlobal(
      JSON.stringify({
        models: { a: "acme/falcon-mini", b: "acme/falcon-max" },
        priority: ["a", "b"],
        crosscheck: ["a"],
      }),
    );
    await scratch.writeProject(JSON.stringify({ crosscheck: ["b"] }));
    const found = await run(scratch.projectDir());
    expect(found.tables.crosscheck).toEqual(["b"]);
  });
});

describe("the dictionary path", () => {
  test("absent means the lexical half is off, and that is not a problem", async () => {
    await scratch.writeProject(JSON.stringify({ models: { light: "acme/falcon-mini" } }));
    const found = await run(scratch.projectDir());
    expect(found.tables.dictionary).toBeUndefined();
    expect(found.problems).toEqual([]);
  });

  test("a relative path resolves against the config file that named it", async () => {
    // Not against the process cwd: a global config can point anywhere, and a
    // relative path written there means next to that file.
    await scratch.writeProject(JSON.stringify({ dictionary: "refs/ste100.json" }));
    const found = await run(scratch.projectDir());
    expect(found.tables.dictionary?.path).toBe(`${scratch.projectDir()}/refs/ste100.json`);
    expect(found.tables.dictionary?.from).toBe(`${scratch.projectDir()}/spectre.json`);
  });

  test("a relative path in the global file resolves against the global file", async () => {
    await scratch.writeGlobal(JSON.stringify({ dictionary: "ste100.json" }));
    await scratch.writeProject(JSON.stringify({ models: { light: "acme/falcon-mini" } }));
    const found = await run(scratch.projectDir());
    expect(found.tables.dictionary?.path).toBe(`${scratch.globalDir()}/ste100.json`);
  });

  test("an absolute path is kept as written", async () => {
    await scratch.writeProject(JSON.stringify({ dictionary: "/Users/x/dict.json" }));
    const found = await run(scratch.projectDir());
    expect(found.tables.dictionary?.path).toBe("/Users/x/dict.json");
  });

  test("the project file overrides the global one", async () => {
    await scratch.writeGlobal(JSON.stringify({ dictionary: "global.json" }));
    await scratch.writeProject(JSON.stringify({ dictionary: "project.json" }));
    const found = await run(scratch.projectDir());
    expect(found.tables.dictionary?.path).toBe(`${scratch.projectDir()}/project.json`);
  });

  test("null removes a path an earlier file set", async () => {
    await scratch.writeGlobal(JSON.stringify({ dictionary: "global.json" }));
    await scratch.writeProject(JSON.stringify({ dictionary: null }));
    const found = await run(scratch.projectDir());
    expect(found.tables.dictionary).toBeUndefined();
  });

  test("a key nobody wrote leaves the earlier path standing", async () => {
    // The distinction that matters: absent is not the same as cleared.
    await scratch.writeGlobal(JSON.stringify({ dictionary: "global.json" }));
    await scratch.writeProject(JSON.stringify({ models: { light: "acme/falcon-mini" } }));
    const found = await run(scratch.projectDir());
    expect(found.tables.dictionary?.path).toBe(`${scratch.globalDir()}/global.json`);
  });

  test("a dictionary that is not a path is a problem that names itself", async () => {
    await scratch.writeProject(JSON.stringify({ dictionary: 7 }));
    const found = await run(scratch.projectDir());
    expect(found.problems.join("\n")).toContain("dictionary");
  });
});

describe("loadProject", () => {
  const projectOf = (directory: string) =>
    Effect.runPromise(loadProject(directory).pipe(Effect.provide(Process.layer)));

  test("the project's own file is read without the global models or profiles", async () => {
    await scratch.writeGlobal(
      JSON.stringify({
        models: { global: "acme/falcon-max" },
        profiles: { explorer: { effort: "high" } },
      }),
    );
    await scratch.writeProject(
      JSON.stringify({
        models: { project: "acme/falcon-mini" },
        profiles: { worker: { effort: "medium" } },
      }),
    );

    const found = await projectOf(scratch.projectDir());
    expect(found.sources).toEqual([`${scratch.projectDir()}/spectre.json`]);
    expect(found.tables.models).toEqual({ project: "acme/falcon-mini" });
    expect(Object.keys(found.tables.profiles)).toEqual(["worker"]);

    const merged = await run(scratch.projectDir());
    expect(merged.tables.models).toEqual({
      global: "acme/falcon-max",
      project: "acme/falcon-mini",
    });
  });

  test("a broken project file reports its own path", async () => {
    await scratch.writeProject("{ broken");
    const found = await projectOf(scratch.projectDir());

    expect(found.problems).toHaveLength(1);
    expect(found.problems[0]).toContain(`${scratch.projectDir()}/spectre.json`);
    expect(found.sources).toEqual([]);
    expect(found.paths).toEqual([`${scratch.projectDir()}/spectre.json`]);
  });

  test("a stored decline returns the default profiles, where the merged read returns none", async () => {
    await scratch.writeProject(JSON.stringify({ setup: "declined" }));
    const found = await projectOf(scratch.projectDir());

    expect(found.tables.setup).toEqual({ from: `${scratch.projectDir()}/spectre.json` });
    expect(found.tables.profiles).toEqual({ ...DEFAULT_PROFILES });

    const merged = await run(scratch.projectDir());
    expect(merged.tables.profiles).toEqual({});
  });

  test("a relative dictionary path resolves beside the project file", async () => {
    await scratch.writeProject(JSON.stringify({ dictionary: "refs/ste100.json" }));
    const found = await projectOf(scratch.projectDir());

    expect(found.tables.dictionary).toEqual({
      path: `${scratch.projectDir()}/refs/ste100.json`,
      from: `${scratch.projectDir()}/spectre.json`,
    });
  });
});

describe("linked git worktree inheritance", () => {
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

  test("host facts answer both worktree questions without a git repository", async () => {
    const mainDir = `${scratch.projectDir()}-facts-main`;
    const linkedDir = `${scratch.projectDir()}-facts-wt`;
    await Bun.write(
      `${mainDir}/spectre.json`,
      JSON.stringify({ models: { main: "acme/falcon-mini" } }),
    );
    await Bun.write(
      `${linkedDir}/spectre.json`,
      JSON.stringify({ models: { linked: "acme/falcon-max" } }),
    );
    await Bun.write(`${linkedDir}/.git`, "gitdir: nowhere\n");

    const clean = await Effect.runPromise(
      load(linkedDir, { canonical: mainDir, dirtyConfig: false }).pipe(
        Effect.provide(Process.layer),
      ),
    );
    expect(clean.sources).toEqual([`${mainDir}/spectre.json`]);
    expect(clean.tables.models).toEqual({ main: "acme/falcon-mini" });
    expect(
      await Effect.runPromise(
        writePath(linkedDir, { canonical: mainDir, dirtyConfig: false }).pipe(
          Effect.provide(Process.layer),
        ),
      ),
    ).toBe(`${mainDir}/spectre.json`);

    const dirty = await Effect.runPromise(
      load(linkedDir, { canonical: mainDir, dirtyConfig: true }).pipe(
        Effect.provide(Process.layer),
      ),
    );
    expect(dirty.sources).toEqual([`${linkedDir}/spectre.json`]);
    expect(dirty.tables.models).toEqual({ linked: "acme/falcon-max" });
    expect(
      await Effect.runPromise(
        writePath(linkedDir, { canonical: mainDir, dirtyConfig: true }).pipe(
          Effect.provide(Process.layer),
        ),
      ),
    ).toBe(`${linkedDir}/spectre.json`);
  });

  test("a linked worktree with no spectre.json inherits an untracked spectre.json from main", async () => {
    const mainDir = `${scratch.projectDir()}-repo`;
    const linkedDir = `${scratch.projectDir()}-wt`;
    await Bun.write(`${mainDir}/README.md`, "hello\n");
    await git(mainDir, ["init", "-b", "main"]);
    await git(mainDir, ["add", "README.md"]);
    await git(mainDir, ["commit", "-m", "init"]);
    await git(mainDir, ["worktree", "add", "-b", "feat-a", linkedDir]);

    await Bun.write(
      `${mainDir}/spectre.json`,
      JSON.stringify({
        provider: "github-copilot",
        models: { carbon: "github-copilot/gemini-4-carbon" },
        priority: ["carbon"],
      }),
    );

    const found = await run(linkedDir);
    expect(found.problems).toEqual([]);
    expect(found.tables.provider).toBe("github-copilot");
    expect(found.tables.models).toEqual({ carbon: "github-copilot/gemini-4-carbon" });
    expect(await git(linkedDir, ["status", "--porcelain"])).toBe("");
  });

  test("uncommitted local edits in main override an untouched tracked spectre.json in a linked worktree, while local edits in the linked worktree win", async () => {
    const mainDir = `${scratch.projectDir()}-tracked-repo`;
    const linkedDir = `${scratch.projectDir()}-tracked-wt`;
    await Bun.write(
      `${mainDir}/spectre.json`,
      JSON.stringify({
        provider: "opencode-go",
        models: { stale: "opencode-go/stale-model" },
        priority: ["stale"],
      }),
    );
    await git(mainDir, ["init", "-b", "main"]);
    await git(mainDir, ["add", "spectre.json"]);
    await git(mainDir, ["commit", "-m", "commit trunk spectre.json"]);
    await git(mainDir, ["worktree", "add", "-b", "feat-b", linkedDir]);

    await Bun.write(
      `${mainDir}/spectre.json`,
      JSON.stringify({
        provider: "github-copilot",
        models: { carbon: "github-copilot/gemini-4-carbon" },
        priority: ["carbon"],
      }),
    );

    const inherited = await run(linkedDir);
    expect(inherited.tables.provider).toBe("github-copilot");
    expect(inherited.tables.models).toEqual({ carbon: "github-copilot/gemini-4-carbon" });
    expect(inherited.notices).toHaveLength(1);
    expect(inherited.notices[0]).toContain(`${linkedDir}/spectre.json`);
    expect(inherited.notices[0]).toContain(`${mainDir}/spectre.json`);

    await Bun.write(
      `${linkedDir}/spectre.json`,
      JSON.stringify({
        provider: "anthropic",
        models: { sonnet: "anthropic/claude-sonnet-4" },
        priority: ["sonnet"],
      }),
    );

    const overridden = await run(linkedDir);
    expect(overridden.tables.provider).toBe("anthropic");
    expect(overridden.tables.models).toEqual({ sonnet: "anthropic/claude-sonnet-4" });
    expect(overridden.notices).toHaveLength(1);
    expect(overridden.notices[0]).toContain(`${mainDir}/spectre.json`);
  });

  test("a clean committed linked file that matches main raises no notice", async () => {
    const mainDir = `${scratch.projectDir()}-same-main`;
    const linkedDir = `${scratch.projectDir()}-same-wt`;
    const body = JSON.stringify({ models: { same: "acme/falcon-mini" } });
    await Bun.write(`${mainDir}/spectre.json`, body);
    await Bun.write(`${linkedDir}/spectre.json`, body);
    await Bun.write(`${linkedDir}/.git`, "gitdir: nowhere\n");

    const found = await Effect.runPromise(
      load(linkedDir, { canonical: mainDir, dirtyConfig: false }).pipe(
        Effect.provide(Process.layer),
      ),
    );
    expect(found.sources).toEqual([`${mainDir}/spectre.json`]);
    expect(found.notices).toEqual([]);
  });
});
