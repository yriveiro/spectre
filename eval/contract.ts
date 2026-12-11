import { join, resolve } from "node:path";
import { parseRegistered, REGISTERED, verify } from "./catalogue";
import { ensureImage, preparePlugin, REPO, type Running, start } from "./container";
import { type Mock, startMock } from "./resume/mock";
import { findScenario } from "./resume/scenario";

const args = Bun.argv.slice(2);
const flagged = (name: string) => args.some((arg) => arg === `--${name}`);
const value = (name: string) =>
  args.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);

const BUILD = flagged("build");
const KEEP = flagged("keep");
const WORKTREE = resolve(value("worktree") ?? REPO);

export const expectedSkills = async (worktree: string): Promise<ReadonlyArray<string>> => {
  const ids: Array<string> = [];
  const glob = new Bun.Glob("skills/definitions/*/index.ts");
  for await (const entry of glob.scan({ cwd: worktree, dot: false, onlyFiles: true })) {
    const id = entry.split("/").at(-2);
    if (id !== undefined) ids.push(id);
  }
  return ids.toSorted();
};

const head = async (): Promise<string> => {
  const out = await Bun.$`git -C ${WORKTREE} rev-parse HEAD`.nothrow().quiet();
  return out.exitCode === 0
    ? out.stdout.toString().trim()
    : `unavailable (${out.stderr.toString().trim()})`;
};

const statusHash = async (): Promise<string> => {
  const out = await Bun.$`git -C ${WORKTREE} status --porcelain`.nothrow().quiet();
  if (out.exitCode !== 0) return `unavailable (${out.stderr.toString().trim()})`;
  return new Bun.CryptoHasher("sha256").update(out.stdout).digest("hex").slice(0, 12);
};

const waitForRegistered = async (
  logs: () => Promise<string>,
  timeoutMs = 30_000,
): Promise<ReadonlyArray<string> | undefined> => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const seen = await logs();
    if (REGISTERED.test(seen)) return parseRegistered(seen);
    await Bun.sleep(300);
  }
  return undefined;
};

const setup = async (): Promise<string | undefined> => {
  try {
    await ensureImage(BUILD);
    const dir = (
      await Bun.$`mktemp -d ${join(Bun.env.TMPDIR ?? "/tmp", "spectre-contract.XXXXXX")}`.quiet()
    ).stdout
      .toString()
      .trim();
    await Bun.$`mkdir -p ${join(dir, "workspace")} ${join(dir, "config")}`.quiet();
    return dir;
  } catch (cause) {
    console.log(
      `    - the contract setup failed: ${cause instanceof Error ? cause.message : String(cause)}`,
    );
    return undefined;
  }
};

const main = async (): Promise<number> => {
  console.log(`  worktree ${WORKTREE}`);
  console.log(`  HEAD     ${await head()}`);
  console.log(`  status   ${await statusHash()}`);

  const runDir = await setup();
  if (runDir === undefined) return 1;

  const workspace = join(runDir, "workspace");
  const configDir = join(runDir, "config");

  let server: Running | undefined;
  let mock: Mock | undefined;
  let registered: ReadonlyArray<string> | undefined;
  let expected: ReadonlyArray<string> = [];
  let findings: Array<string>;

  try {
    const pluginDir = await preparePlugin(runDir, "mock", WORKTREE);
    const scenario = await findScenario("correction");
    mock = startMock(scenario);
    server = await start({ workspace, configDir, pluginDir, mockBaseURL: mock.baseURL });
    await server.client.session.create({
      title: "contract",
      model: { providerID: "mock", id: "resume" },
      location: { directory: server.client.directory },
    });

    expected = await expectedSkills(WORKTREE);
    registered = await waitForRegistered(server.logs);
    findings =
      registered === undefined
        ? [`the server printed no "Registered skills" line in 30s, so the plugin load is unproven`]
        : [...verify(registered, expected)];
  } catch (cause) {
    findings = [`the contract failed: ${cause instanceof Error ? cause.message : String(cause)}`];
  } finally {
    mock?.stop();
    if (KEEP) {
      if (server === undefined) console.log(`  kept   the run dir ${runDir}`);
      else
        console.log(`  kept   ${server.name} on 127.0.0.1:${server.hostPort}; run dir ${runDir}`);
    } else {
      if (server !== undefined) await server.stop();
      await Bun.$`rm -rf ${runDir}`.quiet();
    }
  }

  if (registered !== undefined)
    console.log(`  expected ${expected.length}; registered ${registered.length}`);

  if (findings.length === 0) {
    console.log("  PASS  the container registered the worktree's publish set");
    return 0;
  }
  for (const finding of findings) console.log(`    - ${finding}`);
  return 1;
};

if (import.meta.main) process.exitCode = await main();
