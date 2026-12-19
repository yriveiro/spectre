import { join } from "node:path";

// Every remaining `Schema.optional(` site under tools/definitions must be
// classified here with an exact expected site count and the boundary it
// serves. Wire schemas (tool Input and Output, including payload unions
// inside them) must not appear here: they are Schema.optionalKey, pinned
// per field at their domain boundary tests. A new site, a removed site, or
// a site in an unclassified file fails this check until someone writes down
// which boundary it is and why optionalKey would be wrong there.
//
// The scan is textual (whitespace-tolerant), not AST: an aliased or
// destructured `optional` import evades it. That is accepted best-effort
// coverage for the spelling every wire schema in this repo uses; flipping
// a site by hand under an alias still has to pass the domain boundary pins.

type Classification = {
  readonly boundary: "host-payload" | "external-decode";
  readonly sites: number;
  readonly reason: string;
};

const CLASSIFIED: Readonly<Record<string, Classification>> = {
  "tools/definitions/search/signals.ts": {
    boundary: "host-payload",
    sites: 10,
    reason:
      "decode-only over host hook payloads (JS objects handed to grep/shell/read hooks); in-process callers may carry explicit undefined for genuinely absent fields, and optionalKey would refuse those payloads and silently un-scope the hook",
  },
  "tools/definitions/search/measure.ts": {
    boundary: "host-payload",
    sites: 8,
    reason:
      "SearchInput is decode-only over execute.after event.input hook payloads for query, pattern, expand, impact, uses, around, at and queries; explicit undefined must read as an absent field (empty ask text), not refuse the measurement — the same class as signals.ts",
  },
  "tools/definitions/worktrees/read.ts": {
    boundary: "external-decode",
    sites: 1,
    reason:
      "hostRefusal decodes a foreign unknown cause (host OperationError objects); an explicit-undefined forceRequired must not destroy the message via the String(cause) fallback",
  },
};

const root = join(import.meta.dir, "..");
const sitePattern = /Schema\.optional\s*\(/g;

const glob = new Bun.Glob("tools/definitions/**/*.ts");
const sites = new Map<string, number>();
for await (const file of glob.scan({ cwd: root, onlyFiles: true })) {
  const text = await Bun.file(join(root, file)).text();
  const count = [...text.matchAll(sitePattern)].length;
  if (count > 0) sites.set(file, count);
}

if (process.argv.includes("--flip")) {
  const target = process.argv[process.argv.indexOf("--flip") + 1];
  if (target === undefined || !sites.has(target)) {
    console.error(
      `--flip needs a file with Schema.optional( sites; residue: ${[...sites.keys()].join(", ") || "none"}`,
    );
    process.exit(2);
  }
  const classified = CLASSIFIED[target];
  if (classified !== undefined) {
    console.error(
      `refusing to flip classified ${classified.boundary} file ${target}: ${classified.reason}`,
    );
    process.exit(2);
  }
  const path = join(root, target);
  const text = await Bun.file(path).text();
  await Bun.write(path, text.replace(/Schema\.optional\s*\(/g, "Schema.optionalKey("));
  console.log(
    `flipped ${sites.get(target)} site(s) in ${target}; add boundary pins, then rerun this check`,
  );
  process.exit(0);
}

const problems: Array<string> = [];
for (const [file, count] of sites) {
  const entry = CLASSIFIED[file];
  if (entry === undefined) {
    problems.push(`${file}: ${count} site(s) UNCLASSIFIED`);
  } else if (entry.sites !== count) {
    problems.push(
      `${file}: ${count} site(s), classification pins ${entry.sites} (${entry.boundary}) — recount and re-justify`,
    );
  } else {
    console.log(`${file}: ${count} site(s) classified ${entry.boundary} — ${entry.reason}`);
  }
}
for (const file of Object.keys(CLASSIFIED)) {
  if (!sites.has(file))
    problems.push(`${file}: classified but carries no Schema.optional( sites — stale entry`);
}
if (problems.length > 0) {
  for (const problem of problems) console.error(problem);
  console.error(
    "\nFlip wire sites to Schema.optionalKey with per-field boundary pins, or classify the boundary with its exact site count here.",
  );
  process.exit(1);
}
console.log(
  `\noptional residue classified: ${sites.size} file(s), ${[...sites.values()].reduce((a, b) => a + b, 0)} site(s)`,
);
