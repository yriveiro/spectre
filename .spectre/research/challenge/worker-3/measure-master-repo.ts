import { audit } from "/Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive/tools/definitions/worktrees/survey.ts";

const base = `${Bun.env.TMPDIR ?? "/tmp"}/spectre-master-${process.pid}`;
const main = `${base}/repo`;

const git = async (cwd: string, args: ReadonlyArray<string>) => {
  const proc = Bun.spawn(["git", "-c", "commit.gpgsign=false", ...args], {
    cwd,
    stdout: "pipe",
    stderr: "pipe",
    env: {
      ...Bun.env,
      GIT_AUTHOR_NAME: "t",
      GIT_AUTHOR_EMAIL: "t@t",
      GIT_COMMITTER_NAME: "t",
      GIT_COMMITTER_EMAIL: "t@t",
    },
  });
  const [out, err, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { out: out.trim(), err: err.trim(), code };
};

await Bun.write(`${base}/.keep`, "");
const init = await git(base, ["init", "-q", "-b", "master", main]);
if (init.code !== 0) throw new Error(init.err);
await Bun.write(`${main}/a.txt`, "one\n");
await git(main, ["add", "."]);
await git(main, ["commit", "-q", "-m", "first"]);
await git(main, ["worktree", "add", "-q", "-b", "feature", `${base}/feature`]);

const report = await audit(main);
console.log("MASTER_REPO_AUDIT");
console.log(JSON.stringify(report, null, 2));

await Bun.$`rm -rf ${base}`.quiet();
