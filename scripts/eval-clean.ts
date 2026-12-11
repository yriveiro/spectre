import { rm } from "node:fs/promises";

const USAGE = [
  "usage: bun run eval:clean [--apply] [--days=N]",
  "  Lists every eval/**/.runs/ stamp with its age and size.",
  "  Without --apply nothing is removed. With --apply only stamps",
  "  older than the threshold are removed (default 14 days).",
].join("\n");

const DAY_MS = 86_400_000;

const args = process.argv.slice(2);
let apply = false;
let days = 14;
for (let i = 0; i < args.length; i++) {
  const arg = args[i] ?? "";
  if (arg === "--apply") {
    apply = true;
  } else if (arg === "--help" || arg === "-h") {
    console.log(USAGE);
    process.exit(0);
  } else if (arg.startsWith("--days=")) {
    days = Number(arg.slice("--days=".length));
  } else if (arg === "--days") {
    i++;
    days = Number(args[i]);
  } else {
    console.error(`eval:clean: unknown argument ${arg}\n${USAGE}`);
    process.exit(1);
  }
}
if (!Number.isFinite(days) || days < 0) {
  console.error(`eval:clean: --days must be a number >= 0, got ${args.join(" ")}`);
  process.exit(1);
}

type Stamp = { readonly path: string; readonly ageDays: number; readonly size: string };

const sizeOf = (path: string): string => {
  const proc = Bun.spawnSync(["du", "-sh", path], { stdout: "pipe", stderr: "pipe" });
  if (proc.exitCode !== 0) return "?";
  return proc.stdout.toString().trim().split("\t")[0] ?? "?";
};

const stamps: Array<Stamp> = [];
for await (const entry of new Bun.Glob("eval/**/.runs/*").scan({ cwd: ".", onlyFiles: false })) {
  const stat = await Bun.file(entry)
    .stat()
    .catch(() => undefined);
  if (stat === undefined || !stat.isDirectory()) continue;
  stamps.push({
    path: entry,
    ageDays: (Date.now() - stat.mtime.getTime()) / DAY_MS,
    size: sizeOf(entry),
  });
}
stamps.sort((a, b) => (a.path < b.path ? -1 : 1));

if (stamps.length === 0) {
  console.log("eval:clean: no eval .runs stamps found");
  process.exit(0);
}

for (const stamp of stamps) {
  console.log(`${stamp.path}  ${stamp.ageDays.toFixed(1)}d  ${stamp.size}`);
}

if (!apply) {
  console.log(
    `eval:clean: dry run, ${stamps.length} stamp(s), nothing removed. Pass --apply to remove stamps older than ${days} days.`,
  );
  process.exit(0);
}

let removed = 0;
for (const stamp of stamps) {
  if (stamp.ageDays > days) {
    await rm(stamp.path, { recursive: true, force: true });
    console.log(`eval:clean: removed ${stamp.path}`);
    removed++;
  } else {
    console.log(`eval:clean: kept ${stamp.path}`);
  }
}
console.log(`eval:clean: removed ${removed} of ${stamps.length} stamp(s) older than ${days} days`);
