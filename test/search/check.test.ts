import { afterEach, describe, expect, test } from "bun:test";
import type { Plugin } from "@opencode/plugin/effect";
import { Session } from "@opencode/schema/session";
import { Effect, type Schema } from "effect";
import { ripwire } from "../../tools/definitions/search";
import { decide, shellParse } from "../../tools/definitions/search/policy";
import { memoryOf as stateMemoryOf } from "../../tools/definitions/search/state";
import {
  captureGuard,
  cleanupDirs,
  hostContext,
  makeBin,
  PROJECT,
  tempDir,
  toolContext,
  toolEvent,
  withBinary,
} from "./host";

const FIXTURES = `${import.meta.dir}/fixtures`;
const fixturePath = (name: string) => `${FIXTURES}/${name}`;
const fixtureText = (name: string) => Bun.file(fixturePath(name)).text();

afterEach(cleanupDirs);

const tempFile = async (name: string, content: string): Promise<string> => {
  const dir = tempDir();
  const path = `${dir}/${name}`;
  await Bun.write(path, content);
  return path;
};

const scopedDeltaJson = async (scope: string): Promise<string> =>
  (await fixtureText("delta-scoped.json")).replace(
    '"scope": "tools/definitions/search/*"',
    `"scope": ${JSON.stringify(scope)}`,
  );

const scopedDeltaXml = async (scope: string, at?: string): Promise<string> => {
  const raw = (await fixtureText("delta-scoped.xml")).replace(
    'scope="tools/definitions/search/*"',
    `scope="${scope}"`,
  );
  return at === undefined ? raw : raw.replace('at="44ef5af94+dirty"', `at="${at}"`);
};

const plainDelta = (at: string): string =>
  JSON.stringify({
    baseline: "git-HEAD",
    regressions: 0,
    minor: 0,
    acked: 0,
    stale: 0,
    "new-symbol": 0,
    gating: 0,
    at,
  });

const stubbedRipwire = async (
  deltaContent: string,
  gate: { readonly fixture: string; readonly code: number },
  log?: string,
): Promise<string> => {
  const deltaFile = await tempFile("delta-output.json", deltaContent);
  const logLine = log === undefined ? "" : `printf '%s\\n' "$*" >> '${log}'\n`;
  return makeBin(`#!/bin/sh
if [ "$1" = "--version" ]; then
  echo "ripwire 0.7.2 (Release, built_from=test)"
  exit 0
fi
${logLine}case "$*" in
  *"--quality-delta"*)
    cat '${deltaFile}'
    exit 0
    ;;
  *"--test-gate="*)
    cat '${fixturePath(gate.fixture)}'
    exit ${gate.code}
    ;;
esac
exit 1
`);
};

const echoScopeStub = async (gate: {
  readonly fixture: string;
  readonly code: number;
}): Promise<string> =>
  makeBin(`#!/bin/sh
if [ "$1" = "--version" ]; then
  echo "ripwire 0.7.2 (Release, built_from=test)"
  exit 0
fi
case "$*" in
  *"--quality-delta"*)
    scope=""
    for arg in "$@"; do
      case "$arg" in
        --scope=*) scope="\${arg#--scope=}" ;;
      esac
    done
    if [ -n "$scope" ]; then
      printf '{"baseline":"git-HEAD","regressions":0,"minor":0,"acked":0,"stale":0,"new-symbol":0,"gating":0,"at":"rangebase","scope":"%s"}\\n' "$scope"
    else
      printf '{"baseline":"git-HEAD","regressions":0,"minor":0,"acked":0,"stale":0,"new-symbol":0,"gating":0,"at":"rangebase"}\\n'
    fi
    exit 0
    ;;
  *"--test-gate="*)
    cat '${fixturePath(gate.fixture)}'
    exit ${gate.code}
    ;;
esac
exit 1
`);

const gateFailureStub = async (deltaContent: string, gateBranch: string): Promise<string> => {
  const deltaFile = await tempFile("delta-output.json", deltaContent);
  return makeBin(`#!/bin/sh
if [ "$1" = "--version" ]; then
  echo "ripwire 0.7.2 (Release, built_from=test)"
  exit 0
fi
case "$*" in
  *"--quality-delta"*)
    cat '${deltaFile}'
    exit 0
    ;;
  *"--test-gate="*)
    ${gateBranch}
    ;;
esac
exit 1
`);
};

const checkContext = async (
  directory: string,
  project: string = PROJECT,
  values: Map<string, Schema.Json> = new Map(),
) => {
  const ctx = hostContext(project, directory, values);
  const guard = await captureGuard(() => Effect.void, undefined, ctx);
  return { ctx, guard, values };
};

const editViaGuard = async (
  guard: Awaited<ReturnType<typeof captureGuard>>,
  session: string,
  path: string,
  index: number,
): Promise<void> => {
  await Effect.runPromise(
    guard.callback(toolEvent("edit", { path }, session, `call_edit_${session}_${index}`)),
  );
};

const memoryOf = (ctx: Plugin.Context, session: string) =>
  stateMemoryOf(ctx, Session.ID.make(session));

const landingOf = (ctx: Plugin.Context, session: string, bin: string) =>
  decide(
    {
      surface: "shell",
      command: "git commit -m land",
      parsed: shellParse("git commit -m land"),
    },
    memoryOf(ctx, session),
    { health: { kind: "ready", binary: bin, version: "0.7.2" } },
  );

type CheckInput = Parameters<ReturnType<typeof ripwire>["execute"]>[0];

const checkOf = async (ctx: Plugin.Context, input: CheckInput, session: string) => {
  const result = await Effect.runPromise(ripwire(ctx).execute(input, toolContext(session)));
  if (result.output === undefined || result.output.action !== "check") {
    throw new Error("expected check output");
  }
  return result.output;
};

const git = (repo: string, args: ReadonlyArray<string>): void => {
  const res = Bun.spawnSync(["git", ...args], {
    cwd: repo,
    env: {
      ...Bun.env,
      GIT_CONFIG_COUNT: "2",
      GIT_CONFIG_KEY_0: "commit.gpgsign",
      GIT_CONFIG_VALUE_0: "false",
      GIT_CONFIG_KEY_1: "tag.gpgsign",
      GIT_CONFIG_VALUE_1: "false",
    },
  });
  if (res.exitCode !== 0) throw new Error(res.stderr.toString());
};

const initRepo = (repo: string): void => {
  git(repo, ["init"]);
  git(repo, ["config", "user.name", "Spectre"]);
  git(repo, ["config", "user.email", "spectre@local"]);
};

const commitAll = (repo: string, message: string): void => {
  git(repo, ["add", "."]);
  git(repo, ["commit", "-m", message]);
};

describe("the check flow", () => {
  test("runs --quality-delta --scope=<paths> and --test-gate=<paths> --json, never --affected", async () => {
    const dir = tempDir();
    const log = `${tempDir()}/calls.log`;
    const delta = await scopedDeltaJson("src/one.ts");
    const bin = await stubbedRipwire(delta, { fixture: "test-gate-zero.json", code: 0 }, log);
    await withBinary(bin, async () => {
      const { ctx } = await checkContext(dir, "prj_check_args");
      const output = await checkOf(
        ctx,
        { action: "check", paths: ["src/one.ts"] },
        "ses_check_args",
      );
      expect(output.status).toBe("ok");
      expect(output.commands).toEqual([
        `${bin} ${dir} --quality-delta --scope=src/one.ts`,
        `${bin} ${dir} --test-gate=src/one.ts --json`,
      ]);
      expect(output.commands.every((command) => !command.includes("--affected"))).toBe(true);
      const calls = await Bun.file(log).text();
      expect(calls).toContain("--quality-delta --scope=src/one.ts");
      expect(calls).toContain("--test-gate=src/one.ts --json");
      expect(calls).not.toContain("--affected");
    });
  });

  test("absolute and dot-dot edit paths normalise into relative scope and test-gate paths", async () => {
    const dir = tempDir();
    const delta = await scopedDeltaJson("src/one.ts,src/two.ts");
    const bin = await stubbedRipwire(delta, { fixture: "test-gate-zero.json", code: 0 });
    await withBinary(bin, async () => {
      const { ctx, guard } = await checkContext(dir, "prj_check_normalise");
      const session = "ses_check_normalise";
      await editViaGuard(guard, session, `${dir}/src/one.ts`, 0);
      await editViaGuard(guard, session, "tools/../src/two.ts", 1);
      const output = await checkOf(ctx, {}, session);
      expect(output.status).toBe("ok");
      expect(output.paths).toEqual(["src/one.ts", "src/two.ts"]);
      expect(output.scope).toBe("src/one.ts,src/two.ts");
      expect(output.commands).toEqual([
        `${bin} ${dir} --quality-delta --scope=src/one.ts,src/two.ts`,
        `${bin} ${dir} --test-gate=src/one.ts,src/two.ts --json`,
      ]);
      expect(output.coversSession).toBe(true);
      expect(memoryOf(ctx, session).measured).toEqual({
        delta: 2,
        testGate: 2,
        coversSession: true,
      });
      expect(landingOf(ctx, session, bin).verdict).toEqual({ kind: "pass", why: "measured" });
    });
  });

  test("surfaces rows with hops, run_unknown and folded paths, plus run_first, caps, gauges, counts_floor, declined_calls and at", async () => {
    const dir = tempDir();
    const delta = await scopedDeltaXml("tools/definitions/search/run.ts", "deltasha1");
    const bin = await stubbedRipwire(delta, { fixture: "test-gate-exit4.json", code: 4 });
    await withBinary(bin, async () => {
      const { ctx } = await checkContext(dir, "prj_check_rows");
      const output = await checkOf(
        ctx,
        { action: "check", paths: ["tools/definitions/search/run.ts"] },
        "ses_check_rows",
      );
      expect(output.status).toBe("ok");
      expect(output.sha).toBe("deltasha1");
      expect(output.at).toBe("44ef5af94+dirty");
      expect(output.verdict).toBe("pass");
      expect(output.gating).toBe(0);
      expect(output.regressions).toBe(0);
      expect(output.newSymbols).toBe(0);
      expect(output.obligation).toBe(true);
      expect(output.coversSession).toBe(true);
      expect(output.tests).toBe(10);
      expect(output.untested).toBe(2);
      expect(output.runFirst).toBe(8);
      expect(output.testsCapped).toBe(false);
      expect(output.untestedCapped).toBe(false);
      expect(output.countsFloor).toBe(true);
      expect(output.declinedCalls).toBe(5);
      expect(output.graph).toEqual({ ambiguous: 46, unresolved: 1982, unindexed: 32 });
      expect(output.testsToRun).toEqual([
        {
          paths: [
            "test/durable/lifecycle.test.ts",
            "test/durable/remaining.test.ts",
            "test/ripwire-first.test.ts",
            "test/search/land-gate.test.ts",
            "test/search/report.test.ts",
            "test/tools/catalog-routing.test.ts",
            "test/tools/reachable.test.ts",
            "test/tools/schema-boundary.test.ts",
          ],
          hops: 1,
          n: 8,
          runUnknown: true,
        },
        {
          paths: ["test/issues/read.test.ts"],
          hops: 6,
          runUnknown: true,
        },
        {
          paths: ["test/permissions/tool-gate.test.ts"],
          hops: 8,
          runUnknown: true,
        },
      ]);
      expect(output.untestedBlastRadius).toEqual([
        { sym: "register", p: "tools/index.ts", l: 25, ccx: 0 },
        { sym: "update", p: "tools/index.ts", l: 121, ccx: 0 },
      ]);
      expect(output.summary).toContain("ripwire check (ok at=deltasha1, verdict=pass):");
      expect(output.summary).toContain("delta scope=tools/definitions/search/run.ts");
      expect(output.summary).toContain(
        "test gate: tests=10 untested=2 run_first=8 tests_capped=false untested_capped=false counts_floor=true declined_calls=5 graph_ambiguous=46 graph_unresolved=1982 graph_unindexed=32 at=44ef5af94+dirty obligation=true",
      );
      expect(output.summary).toContain(
        "[hops=1 n=8 run_unknown=true] test/durable/lifecycle.test.ts, test/durable/remaining.test.ts, test/ripwire-first.test.ts, test/search/land-gate.test.ts, test/search/report.test.ts, test/tools/catalog-routing.test.ts, test/tools/reachable.test.ts, test/tools/schema-boundary.test.ts",
      );
      expect(output.summary).toContain("[hops=6 run_unknown=true] test/issues/read.test.ts");
      expect(output.summary).toContain(
        "[hops=8 run_unknown=true] test/permissions/tool-gate.test.ts",
      );
      expect(output.summary).toContain(
        "untested blast radius: register@tools/index.ts:25 (ccx=0), update@tools/index.ts:121 (ccx=0)",
      );
    });
  });

  test("exit 4 sets obligation and clears landing when scope covers every edited path", async () => {
    const dir = tempDir();
    const delta = await scopedDeltaJson("src/one.ts");
    const bin = await stubbedRipwire(delta, { fixture: "test-gate-exit4.json", code: 4 });
    await withBinary(bin, async () => {
      const { ctx, guard } = await checkContext(dir, "prj_check_obligation");
      const session = "ses_check_obligation";
      await editViaGuard(guard, session, "src/one.ts", 0);
      const output = await checkOf(ctx, {}, session);
      expect(output.status).toBe("ok");
      expect(output.obligation).toBe(true);
      expect(output.coversSession).toBe(true);
      expect(output.scope).toBe("src/one.ts");
      expect(output.paths).toEqual(["src/one.ts"]);
      expect(memoryOf(ctx, session).measured).toEqual({
        delta: 1,
        testGate: 1,
        coversSession: true,
      });
      expect(landingOf(ctx, session, bin).verdict).toEqual({ kind: "pass", why: "measured" });
    });
  });

  test("a zero-test answer prints the floor sentence and not zero", async () => {
    const dir = tempDir();
    const delta = await scopedDeltaJson("src/one.ts");
    const bin = await stubbedRipwire(delta, { fixture: "test-gate-zero.json", code: 0 });
    await withBinary(bin, async () => {
      const { ctx } = await checkContext(dir, "prj_check_floor");
      const output = await checkOf(
        ctx,
        { action: "check", paths: ["src/one.ts"] },
        "ses_check_floor",
      );
      expect(output.testsToRun).toEqual([]);
      expect(output.summary).toContain(
        "tests to run: none found within a floor graph (graph_unresolved=2000), not proof none exists.",
      );
      expect(output.summary).toContain("graph_unresolved=2000");
      expect(output.summary.endsWith("tests to run: none")).toBe(false);
    });
  });

  test("missing gate fields stay absent in result and summary", async () => {
    const dir = tempDir();
    const delta = await scopedDeltaJson("src/one.ts");
    const bin = await stubbedRipwire(delta, { fixture: "test-gate-missing.json", code: 0 });
    await withBinary(bin, async () => {
      const { ctx } = await checkContext(dir, "prj_check_missing");
      const output = await checkOf(
        ctx,
        { action: "check", paths: ["src/one.ts"] },
        "ses_check_missing",
      );
      expect(output.testsToRun).toBeUndefined();
      expect(output.tests).toBeUndefined();
      expect(output.untested).toBeUndefined();
      expect(output.runFirst).toBeUndefined();
      expect(output.testsCapped).toBeUndefined();
      expect(output.untestedCapped).toBeUndefined();
      expect(output.untestedBlastRadius).toBeUndefined();
      expect(output.graph?.ambiguous).toBeUndefined();
      expect(output.graph?.unresolved).toBeUndefined();
      expect(output.graph?.unindexed).toBeUndefined();
      expect(output.countsFloor).toBeUndefined();
      expect(output.declinedCalls).toBeUndefined();
      expect(output.at).toBeUndefined();
      expect(output.obligation).not.toBe(true);
      expect(output.summary).toContain("graph_unresolved unknown");
      expect(output.summary).not.toContain("tests=0");
      expect(output.summary).not.toContain("untested=0");
      expect(output.summary).not.toContain("run_first=0");
      expect(output.summary).not.toContain("tests_capped=");
      expect(output.summary).not.toContain("untested_capped=");
      expect(output.summary).not.toContain("counts_floor=");
      expect(output.summary).not.toContain("declined_calls=");
      expect(output.summary).not.toContain("graph_ambiguous=0");
      expect(output.summary).not.toContain("graph_unresolved=0");
      expect(output.summary).not.toContain("graph_unindexed=0");
    });
  });

  test("gate exit 6 sets partial, coversSession false and records no measurement", async () => {
    const dir = tempDir();
    const delta = await scopedDeltaJson("src/one.ts");
    const bin = await stubbedRipwire(delta, { fixture: "test-gate-partial.json", code: 6 });
    await withBinary(bin, async () => {
      const values = new Map<string, Schema.Json>();
      const { ctx, guard } = await checkContext(dir, "prj_check_gate6", values);
      const session = "ses_check_gate6";
      await editViaGuard(guard, session, "src/one.ts", 0);
      const output = await checkOf(ctx, {}, session);
      expect(output.status).toBe("partial");
      expect(output.coversSession).toBe(false);
      expect(output.obligation).not.toBe(true);
      expect(memoryOf(ctx, session).measured).toEqual({ coversSession: false });
      expect(memoryOf(ctx, session).touched).toBe(0);
      expect(values.size).toBe(0);
      expect(landingOf(ctx, session, bin).verdict.kind).toBe("refuse");
    });
  });

  test("malformed or empty delta stdout sets partial, coversSession false and records no measurement", async () => {
    for (const [index, deltaContent] of ['{"gating":', ""].entries()) {
      const dir = tempDir();
      const bin = await stubbedRipwire(deltaContent, { fixture: "test-gate-zero.json", code: 0 });
      await withBinary(bin, async () => {
        const values = new Map<string, Schema.Json>();
        const session = `ses_check_delta_unparsed_${index}`;
        const { ctx, guard } = await checkContext(dir, `prj_check_delta_unparsed_${index}`, values);
        await editViaGuard(guard, session, "src/one.ts", 0);
        const output = await checkOf(ctx, {}, session);
        expect(output.status).toBe("partial");
        expect(output.coversSession).toBe(false);
        expect(output.summary).toContain("could not be parsed");
        expect(memoryOf(ctx, session).measured).toEqual({ coversSession: false });
        expect(memoryOf(ctx, session).touched).toBe(0);
        expect(values.size).toBe(0);
        expect(landingOf(ctx, session, bin).verdict.kind).toBe("refuse");
      });
    }
  });

  test("gate exit 1, 5 and timeout set partial with failure and no testGate credit", async () => {
    const cases = [
      {
        name: "ses_check_gate1",
        branch: 'echo "gate one failed" >&2\nexit 1',
        expect: "gate one failed",
      },
      {
        name: "ses_check_gate5",
        branch: "exit 5",
        expect: "ripwire --test-gate exited 5.",
      },
      {
        name: "ses_check_timeout",
        branch: "exec sleep 30",
        expect: "ripwire --test-gate did not answer within 20000ms.",
      },
    ];
    for (const [index, one] of cases.entries()) {
      const dir = tempDir();
      const delta = await scopedDeltaJson("src/one.ts");
      const bin = await gateFailureStub(delta, one.branch);
      await withBinary(bin, async () => {
        const { ctx, guard } = await checkContext(dir, `prj_check_fail_${index}`);
        await editViaGuard(guard, one.name, "src/one.ts", 0);
        const output = await checkOf(ctx, {}, one.name);
        expect(output.status).toBe("partial");
        expect(output.coversSession).toBe(false);
        expect(output.summary).toContain(one.expect);
        expect(memoryOf(ctx, one.name).measured).toEqual({ coversSession: false });
        expect(memoryOf(ctx, one.name).touched).toBe(0);
        expect(landingOf(ctx, one.name, bin).verdict.kind).toBe("refuse");
      });
    }
  }, 35_000);

  test("range expands via git diff --name-only and feeds scope and test-gate", async () => {
    const repo = tempDir();
    initRepo(repo);
    await Bun.write(`${repo}/src/base.ts`, "export const base = 1;\n");
    await Bun.write(`${repo}/README.md`, "# Doc\n");
    commitAll(repo, "base");
    await Bun.write(`${repo}/src/a.ts`, "export const a = 1;\n");
    await Bun.write(`${repo}/src/b.ts`, "export const b = 1;\n");
    await Bun.write(`${repo}/README.md`, "# Updated\n");
    commitAll(repo, "change");
    const delta = await scopedDeltaXml("src/a.ts,src/b.ts", "rangebase");
    const bin = await stubbedRipwire(delta, { fixture: "test-gate-zero.json", code: 0 });
    await withBinary(bin, async () => {
      const { ctx } = await checkContext(repo, "prj_check_range");
      const output = await checkOf(
        ctx,
        { action: "check", range: "HEAD~1..HEAD" },
        "ses_check_range",
      );
      expect(output.paths).toEqual(["src/a.ts", "src/b.ts"]);
      expect(output.commands).toEqual([
        `${bin} ${repo} --quality-delta=HEAD~1..HEAD --scope=src/a.ts,src/b.ts`,
        `${bin} ${repo} --test-gate=src/a.ts,src/b.ts --json`,
      ]);
      expect(output.coversSession).toBe(true);
    });
  });

  test("range over 100 code files returns partial before spawning ripwire", async () => {
    const repo = tempDir();
    initRepo(repo);
    await Bun.write(`${repo}/README.md`, "# Doc\n");
    commitAll(repo, "base");
    for (let index = 0; index < 101; index += 1) {
      await Bun.write(`${repo}/src/f${index}.ts`, `export const v${index} = ${index};\n`);
    }
    commitAll(repo, "many");
    const log = `${tempDir()}/calls.log`;
    const bin = await makeBin(`#!/bin/sh
if [ "$1" = "--version" ]; then
  echo "ripwire 0.7.2 (Release, built_from=test)"
  exit 0
fi
printf '%s\\n' "$*" >> '${log}'
exit 0
`);
    await withBinary(bin, async () => {
      const { ctx } = await checkContext(repo, "prj_check_cap");
      const output = await checkOf(
        ctx,
        { action: "check", range: "HEAD~1..HEAD" },
        "ses_check_cap",
      );
      expect(output.status).toBe("partial");
      expect(output.coversSession).toBe(false);
      expect(
        output.commands.some((command) =>
          command.includes("git diff --name-only --relative HEAD~1..HEAD"),
        ),
      ).toBe(true);
      expect(output.summary).toContain("100");
      expect(await Bun.file(log).exists()).toBe(false);
    });
  });

  test("range with no code paths runs quality-delta=<range> alone", async () => {
    const repo = tempDir();
    initRepo(repo);
    await Bun.write(`${repo}/README.md`, "# Doc\n");
    commitAll(repo, "base");
    await Bun.write(`${repo}/README.md`, "# Updated\n");
    commitAll(repo, "doc");
    const log = `${tempDir()}/calls.log`;
    const deltaFile = await tempFile("delta-output.json", plainDelta("docbase"));
    const bin = await makeBin(`#!/bin/sh
if [ "$1" = "--version" ]; then
  echo "ripwire 0.7.2 (Release, built_from=test)"
  exit 0
fi
printf '%s\\n' "$*" >> '${log}'
case "$*" in
  *"--quality-delta=HEAD~1..HEAD"*)
    cat '${deltaFile}'
    exit 0
    ;;
esac
exit 1
`);
    await withBinary(bin, async () => {
      const { ctx } = await checkContext(repo, "prj_check_empty_range");
      const output = await checkOf(
        ctx,
        { action: "check", range: "HEAD~1..HEAD" },
        "ses_check_empty_range",
      );
      expect(output.status).toBe("ok");
      expect(output.paths).toEqual([]);
      expect(output.commands).toEqual([`${bin} ${repo} --quality-delta=HEAD~1..HEAD`]);
      expect(output.testsToRun).toBeUndefined();
      expect(output.coversSession).toBe(false);
      const calls = await Bun.file(log).text();
      expect(calls).not.toContain("--test-gate");
      expect(calls.trim().split("\n")).toEqual([`${repo} --quality-delta=HEAD~1..HEAD`]);
    });
  });

  test("range check scopes to the range and refuses landing for an uncommitted edit outside it", async () => {
    const repo = tempDir();
    initRepo(repo);
    await Bun.write(`${repo}/README.md`, "# Doc\n");
    commitAll(repo, "base");
    await Bun.write(`${repo}/src/a.ts`, "export const a = 1;\n");
    commitAll(repo, "change");
    await Bun.write(`${repo}/src/c.ts`, "export const c = 1;\n");
    const bin = await echoScopeStub({ fixture: "test-gate-zero.json", code: 0 });
    await withBinary(bin, async () => {
      const { ctx, guard } = await checkContext(repo, "prj_check_range_outside");
      const session = "ses_check_range_outside";
      await editViaGuard(guard, session, "src/c.ts", 0);
      const output = await checkOf(ctx, { action: "check", range: "HEAD~1..HEAD" }, session);
      expect(output.status).toBe("ok");
      expect(output.paths).toEqual(["src/a.ts", "src/c.ts"]);
      expect(output.scope).toBe("src/a.ts");
      expect(output.commands).toEqual([
        `${bin} ${repo} --quality-delta=HEAD~1..HEAD --scope=src/a.ts`,
        `${bin} ${repo} --test-gate=src/a.ts,src/c.ts --json`,
      ]);
      expect(output.coversSession).toBe(false);
      expect(memoryOf(ctx, session).measured).toEqual({
        delta: 1,
        testGate: 1,
        coversSession: false,
      });
      expect(landingOf(ctx, session, bin).verdict.kind).toBe("refuse");
    });
  });

  test("an empty range with an uncommitted edit keeps coversSession false and refuses landing", async () => {
    const repo = tempDir();
    initRepo(repo);
    await Bun.write(`${repo}/README.md`, "# Doc\n");
    commitAll(repo, "base");
    await Bun.write(`${repo}/README.md`, "# Updated\n");
    commitAll(repo, "doc");
    await Bun.write(`${repo}/src/c.ts`, "export const c = 1;\n");
    const bin = await echoScopeStub({ fixture: "test-gate-zero.json", code: 0 });
    await withBinary(bin, async () => {
      const { ctx, guard } = await checkContext(repo, "prj_check_empty_range_edit");
      const session = "ses_check_empty_range_edit";
      await editViaGuard(guard, session, "src/c.ts", 0);
      const output = await checkOf(ctx, { action: "check", range: "HEAD~1..HEAD" }, session);
      expect(output.status).toBe("ok");
      expect(output.paths).toEqual(["src/c.ts"]);
      expect(output.scope).toBeUndefined();
      expect(output.commands).toEqual([
        `${bin} ${repo} --quality-delta=HEAD~1..HEAD`,
        `${bin} ${repo} --test-gate=src/c.ts --json`,
      ]);
      expect(output.coversSession).toBe(false);
      expect(memoryOf(ctx, session).measured).toEqual({
        delta: 1,
        testGate: 1,
        coversSession: false,
      });
      expect(landingOf(ctx, session, bin).verdict.kind).toBe("refuse");
    });
  });

  test("a dirty in-range path after its commit keeps coversSession false", async () => {
    const repo = tempDir();
    initRepo(repo);
    await Bun.write(`${repo}/README.md`, "# Doc\n");
    commitAll(repo, "base");
    await Bun.write(`${repo}/src/a.ts`, "export const a = 1;\n");
    commitAll(repo, "change");
    await Bun.write(`${repo}/src/a.ts`, "export const a = 2;\n");
    const bin = await echoScopeStub({ fixture: "test-gate-zero.json", code: 0 });
    await withBinary(bin, async () => {
      const { ctx, guard } = await checkContext(repo, "prj_check_range_dirty");
      const session = "ses_check_range_dirty";
      await editViaGuard(guard, session, "src/a.ts", 0);
      const output = await checkOf(ctx, { action: "check", range: "HEAD~1..HEAD" }, session);
      expect(output.status).toBe("ok");
      expect(output.paths).toEqual(["src/a.ts"]);
      expect(output.scope).toBe("src/a.ts");
      expect(output.coversSession).toBe(false);
      expect(memoryOf(ctx, session).measured).toEqual({
        delta: 1,
        testGate: 1,
        coversSession: false,
      });
      expect(landingOf(ctx, session, bin).verdict.kind).toBe("refuse");
    });
  });

  test("a clean committed in-range edit keeps coversSession true and landing passes", async () => {
    const repo = tempDir();
    initRepo(repo);
    await Bun.write(`${repo}/README.md`, "# Doc\n");
    commitAll(repo, "base");
    await Bun.write(`${repo}/src/a.ts`, "export const a = 1;\n");
    commitAll(repo, "change");
    const bin = await echoScopeStub({ fixture: "test-gate-zero.json", code: 0 });
    await withBinary(bin, async () => {
      const { ctx, guard } = await checkContext(repo, "prj_check_range_clean");
      const session = "ses_check_range_clean";
      await editViaGuard(guard, session, "src/a.ts", 0);
      const output = await checkOf(ctx, { action: "check", range: "HEAD~1..HEAD" }, session);
      expect(output.status).toBe("ok");
      expect(output.paths).toEqual(["src/a.ts"]);
      expect(output.scope).toBe("src/a.ts");
      expect(output.coversSession).toBe(true);
      expect(memoryOf(ctx, session).measured).toEqual({
        delta: 1,
        testGate: 1,
        coversSession: true,
      });
      expect(landingOf(ctx, session, bin).verdict).toEqual({ kind: "pass", why: "measured" });
    });
  });

  test("a range check omits an unrelated dirty sibling from paths and scope", async () => {
    const repo = tempDir();
    initRepo(repo);
    await Bun.write(`${repo}/README.md`, "# Doc\n");
    commitAll(repo, "base");
    await Bun.write(`${repo}/src/a.ts`, "export const a = 1;\n");
    commitAll(repo, "change");
    await Bun.write(`${repo}/src/dirty.ts`, "export const d = 1;\n");
    const bin = await echoScopeStub({ fixture: "test-gate-zero.json", code: 0 });
    await withBinary(bin, async () => {
      const { ctx } = await checkContext(repo, "prj_check_range_sibling");
      const output = await checkOf(
        ctx,
        { action: "check", range: "HEAD~1..HEAD" },
        "ses_check_range_sibling",
      );
      expect(output.status).toBe("ok");
      expect(output.paths).toEqual(["src/a.ts"]);
      expect(output.scope).toBe("src/a.ts");
      expect(output.commands).toEqual([
        `${bin} ${repo} --quality-delta=HEAD~1..HEAD --scope=src/a.ts`,
        `${bin} ${repo} --test-gate=src/a.ts --json`,
      ]);
    });
  });

  test("a failed git status read under a range keeps coversSession false and is not a crash", async () => {
    const repo = tempDir();
    initRepo(repo);
    await Bun.write(`${repo}/README.md`, "# Doc\n");
    commitAll(repo, "base");
    await Bun.write(`${repo}/src/a.ts`, "export const a = 1;\n");
    commitAll(repo, "change");
    const realGit = Bun.which("git");
    if (realGit === null) throw new Error("git was not found");
    const fakeDir = tempDir();
    const fakeGit = `${fakeDir}/git`;
    await Bun.write(
      fakeGit,
      `#!/bin/sh
if [ "$1" = "status" ]; then
  echo "status failed" >&2
  exit 1
fi
exec '${realGit}' "$@"
`,
    );
    await Bun.spawn(["chmod", "+x", fakeGit]).exited;
    const previousPath = Bun.env.PATH;
    const bin = await echoScopeStub({ fixture: "test-gate-zero.json", code: 0 });
    await withBinary(bin, async () => {
      const { ctx, guard } = await checkContext(repo, "prj_check_range_git_fail");
      const session = "ses_check_range_git_fail";
      await editViaGuard(guard, session, "src/a.ts", 0);
      Bun.env.PATH = `${fakeDir}:${previousPath ?? ""}`;
      try {
        const output = await checkOf(ctx, { action: "check", range: "HEAD~1..HEAD" }, session);
        expect(output.status).toBe("ok");
        expect(output.coversSession).toBe(false);
        expect(landingOf(ctx, session, bin).verdict.kind).toBe("refuse");
      } finally {
        if (previousPath === undefined) delete Bun.env.PATH;
        else Bun.env.PATH = previousPath;
      }
    });
  });

  test("a session under a repo subdirectory maps git status paths relative to that directory", async () => {
    const repo = tempDir();
    initRepo(repo);
    await Bun.write(`${repo}/README.md`, "# Doc\n");
    await Bun.write(`${repo}/src/a.ts`, "export const rootA = 1;\n");
    await Bun.write(`${repo}/sub/a.ts`, "export const a = 1;\n");
    await Bun.write(`${repo}/sub/src/a.ts`, "export const nested = 1;\n");
    commitAll(repo, "base");
    await Bun.write(`${repo}/src/a.ts`, "export const rootA = 2;\n");
    await Bun.write(`${repo}/sub/a.ts`, "export const a = 2;\n");
    await Bun.write(`${repo}/sub/src/a.ts`, "export const nested = 2;\n");
    await Bun.write(`${repo}/b.ts`, "export const rootB = 1;\n");
    await Bun.write(`${repo}/sub/new.ts`, "export const fresh = 1;\n");
    const sub = `${repo}/sub`;
    const delta = await scopedDeltaJson("a.ts,new.ts,src/a.ts");
    const bin = await stubbedRipwire(delta, { fixture: "test-gate-zero.json", code: 0 });
    await withBinary(bin, async () => {
      const { ctx } = await checkContext(sub, "prj_check_subdir");
      const output = await checkOf(ctx, {}, "ses_check_subdir");
      expect(output.status).toBe("ok");
      expect(output.paths).toEqual(["a.ts", "new.ts", "src/a.ts"]);
      expect(output.scope).toBe("a.ts,new.ts,src/a.ts");
      expect(output.commands).toEqual([
        `${bin} ${sub} --quality-delta --scope=a.ts,new.ts,src/a.ts`,
        `${bin} ${sub} --test-gate=a.ts,new.ts,src/a.ts --json`,
      ]);
      expect(output.coversSession).toBe(true);
    });
  });

  test("a range check from a repo subdirectory uses --relative paths and excludes files outside it", async () => {
    const repo = tempDir();
    initRepo(repo);
    await Bun.write(`${repo}/README.md`, "# Doc\n");
    await Bun.write(`${repo}/sub/base.ts`, "export const base = 1;\n");
    commitAll(repo, "base");
    await Bun.write(`${repo}/b.ts`, "export const rootB = 1;\n");
    await Bun.write(`${repo}/sub/a.ts`, "export const a = 1;\n");
    await Bun.write(`${repo}/sub/src/nested.ts`, "export const nested = 1;\n");
    commitAll(repo, "change");
    const sub = `${repo}/sub`;
    const delta = await scopedDeltaJson("a.ts,src/nested.ts");
    const bin = await stubbedRipwire(delta, { fixture: "test-gate-zero.json", code: 0 });
    await withBinary(bin, async () => {
      const { ctx } = await checkContext(sub, "prj_check_subdir_range");
      const output = await checkOf(
        ctx,
        { action: "check", range: "HEAD~1..HEAD" },
        "ses_check_subdir_range",
      );
      expect(output.status).toBe("ok");
      expect(output.paths).toEqual(["a.ts", "src/nested.ts"]);
      expect(output.scope).toBe("a.ts,src/nested.ts");
      expect(output.commands).toEqual([
        `${bin} ${sub} --quality-delta=HEAD~1..HEAD --scope=a.ts,src/nested.ts`,
        `${bin} ${sub} --test-gate=a.ts,src/nested.ts --json`,
      ]);
      expect(output.coversSession).toBe(true);
    });
  });

  test("delta scope attributes stale, stale_by_kind, acked, scoped_out, scoped_out_gating, scope surface in XML and JSON", async () => {
    for (const fixture of ["delta-scoped.xml", "delta-scoped.json"]) {
      const dir = tempDir();
      const deltaFile = await tempFile(fixture, await fixtureText(fixture));
      const safe = fixture.replace(/\W/g, "_");
      const bin = await makeBin(`#!/bin/sh
if [ "$1" = "--version" ]; then
  echo "ripwire 0.7.2 (Release, built_from=test)"
  exit 0
fi
case "$*" in
  *"--quality-delta"*)
    cat '${deltaFile}'
    exit 0
    ;;
  *"--test-gate="*)
    cat '${fixturePath("test-gate-zero.json")}'
    exit 0
    ;;
esac
exit 1
`);
      await withBinary(bin, async () => {
        const { ctx } = await checkContext(dir, `prj_check_delta_${safe}`);
        const output = await checkOf(
          ctx,
          { action: "check", paths: ["tools/definitions/search/run.ts"] },
          `ses_check_delta_${safe}`,
        );
        const staleByKind =
          "api-surface:2,dead-code:1,duplication:24,new-clone-of-reused-helper:13,params:1,short-horizon-churn:5";
        expect(output.sha).toBe("44ef5af94+dirty");
        expect(output.scope).toBe("tools/definitions/search/*");
        expect(output.scopedOut).toBe(0);
        expect(output.scopedOutGating).toBe(0);
        expect(output.stale).toBe(46);
        expect(output.staleByKind).toBe(staleByKind);
        expect(output.acked).toBe(0);
        expect(output.coversSession).toBe(false);
        expect(output.summary).toContain("delta scope=tools/definitions/search/*");
        expect(output.summary).toContain("scoped_out=0");
        expect(output.summary).toContain("scoped_out_gating=0");
        expect(output.summary).toContain("covers_session=false");
        expect(output.summary).toContain("stale=46");
        expect(output.summary).toContain(`stale_by_kind=${staleByKind}`);
        expect(output.summary).toContain("acked=0");
      });
    }
  });

  test("unsafe path list and over-64 paths run unscoped with coversSession false and landing refused", async () => {
    const dir = tempDir();
    const delta = plainDelta("unscoped1");
    const bin = await stubbedRipwire(delta, { fixture: "test-gate-zero.json", code: 0 });
    await withBinary(bin, async () => {
      const unsafePath = "src/a,b.ts";
      const unsafe = await checkContext(dir, "prj_check_unsafe");
      await editViaGuard(unsafe.guard, "ses_check_unsafe", unsafePath, 0);
      const unsafeOut = await checkOf(unsafe.ctx, {}, "ses_check_unsafe");
      expect(unsafeOut.paths).toEqual([unsafePath]);
      expect(unsafeOut.scope).toBeUndefined();
      expect(unsafeOut.coversSession).toBe(false);
      expect(unsafeOut.commands).toEqual([
        `${bin} ${dir} --quality-delta`,
        `${bin} ${dir} --test-gate=${unsafePath} --json`,
      ]);
      expect(memoryOf(unsafe.ctx, "ses_check_unsafe").measured).toEqual({
        delta: 1,
        testGate: 1,
        coversSession: false,
      });
      expect(landingOf(unsafe.ctx, "ses_check_unsafe", bin).verdict.kind).toBe("refuse");

      const many = Array.from({ length: 65 }, (_, index) => `src/f${index}.ts`);
      const manyCtx = await checkContext(dir, "prj_check_many");
      await editViaGuard(manyCtx.guard, "ses_check_many", "src/f0.ts", 0);
      const manyOut = await checkOf(
        manyCtx.ctx,
        { action: "check", paths: many },
        "ses_check_many",
      );
      expect(manyOut.paths).toHaveLength(65);
      expect(manyOut.scope).toBeUndefined();
      expect(manyOut.coversSession).toBe(false);
      expect(manyOut.commands).toHaveLength(2);
      expect(manyOut.commands[0]).toBe(`${bin} ${dir} --quality-delta`);
      expect(manyOut.commands[0]?.includes("--scope=")).toBe(false);
      expect(manyOut.commands[1]?.startsWith(`${bin} ${dir} --test-gate=`)).toBe(true);
      expect(manyOut.commands[1]?.endsWith(" --json")).toBe(true);
      expect(memoryOf(manyCtx.ctx, "ses_check_many").measured).toEqual({
        delta: 1,
        testGate: 1,
        coversSession: false,
      });
      expect(landingOf(manyCtx.ctx, "ses_check_many", bin).verdict.kind).toBe("refuse");
    });
  });

  test("subset paths record both counts with coversSession false, then a full check covers and lands", async () => {
    const dir = tempDir();
    const oneFile = await tempFile("delta-one.json", await scopedDeltaJson("src/one.ts"));
    const bothFile = await tempFile(
      "delta-both.json",
      await scopedDeltaJson("src/one.ts,src/two.ts"),
    );
    const bin = await makeBin(`#!/bin/sh
if [ "$1" = "--version" ]; then
  echo "ripwire 0.7.2 (Release, built_from=test)"
  exit 0
fi
case "$*" in
  *"--test-gate="*)
    cat '${fixturePath("test-gate-zero.json")}'
    exit 0
    ;;
  *"--scope=src/one.ts,src/two.ts"*)
    cat '${bothFile}'
    exit 0
    ;;
  *"--scope=src/one.ts"*)
    cat '${oneFile}'
    exit 0
    ;;
esac
exit 1
`);
    await withBinary(bin, async () => {
      const { ctx, guard } = await checkContext(dir, "prj_check_subset");
      const session = "ses_check_subset";
      await editViaGuard(guard, session, "src/one.ts", 0);
      await editViaGuard(guard, session, "src/two.ts", 1);
      const subset = await checkOf(ctx, { action: "check", paths: ["src/one.ts"] }, session);
      expect(subset.status).toBe("ok");
      expect(subset.paths).toEqual(["src/one.ts"]);
      expect(subset.coversSession).toBe(false);
      expect(memoryOf(ctx, session).measured).toEqual({
        delta: 2,
        testGate: 2,
        coversSession: false,
      });
      expect(landingOf(ctx, session, bin).verdict.kind).toBe("refuse");

      const full = await checkOf(ctx, {}, session);
      expect(full.status).toBe("ok");
      expect(full.paths).toEqual(["src/one.ts", "src/two.ts"]);
      expect(full.coversSession).toBe(true);
      expect(memoryOf(ctx, session).measured).toEqual({
        delta: 2,
        testGate: 2,
        coversSession: true,
      });
      expect(landingOf(ctx, session, bin).verdict).toEqual({ kind: "pass", why: "measured" });
    });
  });

  test("a scope that matches nothing sets coversSession false", async () => {
    const dir = tempDir();
    const gateFile = fixturePath("test-gate-zero.json");
    const bin = await makeBin(`#!/bin/sh
if [ "$1" = "--version" ]; then
  echo "ripwire 0.7.2 (Release, built_from=test)"
  exit 0
fi
case "$*" in
  *"--quality-delta"*)
    echo "scope matched no files" >&2
    exit 1
    ;;
  *"--test-gate="*)
    cat '${gateFile}'
    exit 0
    ;;
esac
exit 1
`);
    await withBinary(bin, async () => {
      const { ctx, guard } = await checkContext(dir, "prj_check_unmatched");
      const session = "ses_check_unmatched";
      await editViaGuard(guard, session, "src/one.ts", 0);
      const output = await checkOf(ctx, {}, session);
      expect(output.status).toBe("refused");
      expect(output.coversSession).toBe(false);
      expect(output.summary).toContain("scope matched no files");
      expect(output.obligation).not.toBe(true);
      expect(memoryOf(ctx, session).measured).toEqual({ coversSession: false });
      expect(memoryOf(ctx, session).touched).toBe(0);
      expect(landingOf(ctx, session, bin).verdict.kind).toBe("refuse");
    });
  });

  test("a gate-file edit names .ripwire_quality_acks/.ripwire_arch_baseline/.ripwire_config in the summary, and other edits do not", async () => {
    const dir = tempDir();
    const delta = await scopedDeltaJson("src/one.ts");
    const bin = await stubbedRipwire(delta, { fixture: "test-gate-zero.json", code: 0 });
    await withBinary(bin, async () => {
      const { ctx, guard } = await checkContext(dir, "prj_check_gate_edit");
      const session = "ses_check_gate_edit";
      await editViaGuard(guard, session, ".ripwire_quality_acks", 0);
      await editViaGuard(guard, session, ".ripwire_arch_baseline", 1);
      await editViaGuard(guard, session, ".ripwire_config", 2);
      const output = await checkOf(ctx, { action: "check", paths: ["src/one.ts"] }, session);
      expect(output.summary).toContain(
        "; gate-edited=.ripwire_arch_baseline,.ripwire_config,.ripwire_quality_acks",
      );

      const other = await checkContext(dir, "prj_check_other_edit");
      const otherSession = "ses_check_other_edit";
      await editViaGuard(other.guard, otherSession, "src/one.ts", 0);
      const otherOutput = await checkOf(
        other.ctx,
        { action: "check", paths: ["src/one.ts"] },
        otherSession,
      );
      expect(otherOutput.summary).not.toContain("gate-edited");
    });
  });
});
