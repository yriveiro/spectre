const CODE = /\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs|json|jsonc|css|gql|graphql|html)$/;

const git = (args: Array<string>): Array<string> => {
  const proc = Bun.spawnSync(["git", ...args], { stdout: "pipe", stderr: "pipe" });
  if (proc.exitCode !== 0) return [];
  return proc.stdout
    .toString()
    .split("\n")
    .filter((line) => line !== "");
};

const base = ["origin/HEAD", "origin/main", "main"].find(
  (ref) => Bun.spawnSync(["git", "rev-parse", "--verify", "--quiet", ref]).exitCode === 0,
);

if (base === undefined) {
  console.error("check-changed: no base ref resolves, so the changed set is unknown");
  process.exit(1);
}

const changed = new Set([
  ...git(["diff", "--name-only", "--diff-filter=ACMR", `${base}...HEAD`]),
  ...git(["diff", "--name-only", "--diff-filter=ACMR", "HEAD"]),
  ...git(["ls-files", "--others", "--exclude-standard"]),
]);

const paths = [...changed].filter((path) => CODE.test(path) && Bun.file(path).size > 0);

if (paths.length === 0) {
  console.log("check-changed: no changed code files");
  process.exit(0);
}

const biome = Bun.which("biome") ?? "biome";
const proc = Bun.spawnSync([biome, "check", ...paths], { stdout: "inherit", stderr: "inherit" });
process.exit(proc.exitCode ?? 1);
