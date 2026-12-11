#!/usr/bin/env bun

import { Glob } from "bun";
import { HOST_VERSION } from "./host-version";

const ROOT = `${import.meta.dir}/..`;

export const REFERENCES =
  /\b(?:[\w./@-]+\/)*[\w./@-]+\.(?:ts|tsx|md|mdx|json|jsonc)\b:(?:\d+)(?:-\d+)?/g;
export const L_REFERENCES = /`([^`\n]+?\.(?:ts|tsx|md|mdx|json|jsonc))`\s+L(\d+)(?:-(\d+))?/g;
export const LINE_REFERENCE = /^(.+?):(\d+)(?:-(\d+))?$/;

export type Reference = { readonly text: string; readonly line: number };

export const referencesOf = (source: string): ReadonlyArray<Reference> => {
  const out: Array<Reference> = [];
  source.split("\n").forEach((line, index) => {
    for (const match of line.matchAll(REFERENCES)) {
      out.push({ text: match[0], line: index + 1 });
    }
    for (const match of line.matchAll(L_REFERENCES)) {
      const range = match[3] === undefined ? match[2] : `${match[2]}-${match[3]}`;
      out.push({ text: `${match[1]}:${range}`, line: index + 1 });
    }
  });
  return out;
};

export const isUpstream = (path: string): boolean => /^(?:packages|sdks|services)\//.test(path);

export const isLocal = (path: string): boolean =>
  !isUpstream(path) &&
  !path.startsWith("/") &&
  !path.startsWith("~") &&
  !path.includes("://") &&
  !/^[a-zA-Z]:[\\/]/.test(path);

export type CitationKind = "upstream" | "local";

export type Citation = {
  readonly page: string;
  readonly path: string;
  readonly first: number;
  readonly last: number;
  readonly line: number;
  readonly key: string;
  readonly kind: CitationKind;
};

const citationOf = (page: string, reference: Reference): Citation | undefined => {
  const match = LINE_REFERENCE.exec(reference.text);
  if (match === null) return undefined;
  const path = match[1] ?? "";
  const kind: CitationKind | undefined = isUpstream(path)
    ? "upstream"
    : isLocal(path)
      ? "local"
      : undefined;
  if (kind === undefined) return undefined;
  const first = Number(match[2]);
  const last = match[3] === undefined ? first : Number(match[3]);
  return {
    page,
    path,
    first,
    last,
    line: reference.line,
    key: `${page}|${path}:${first}-${last}`,
    kind,
  };
};

export const citationsOf = (page: string, body: string): ReadonlyArray<Citation> => {
  const byKey = new Map<string, Citation>();
  for (const reference of referencesOf(body)) {
    const citation = citationOf(page, reference);
    if (citation !== undefined) byKey.set(citation.key, citation);
  }
  return [...byKey.values()];
};

const splitLines = (text: string): Array<string> => {
  if (text === "") return [];
  const lines = text.split("\n");
  if (lines[lines.length - 1] === "") lines.pop();
  return lines;
};

const cache = new Map<string, ReadonlyArray<string> | undefined>();

export const upstreamLines = (
  repo: string,
  tag: string,
  path: string,
): ReadonlyArray<string> | undefined => {
  const key = `${repo}\u0000${tag}\u0000${path}`;
  if (cache.has(key)) return cache.get(key);
  const result = Bun.spawnSync(["git", "-C", repo, "show", `${tag}:${path}`], {
    stdout: "pipe",
    stderr: "ignore",
  });
  const lines = result.exitCode === 0 ? splitLines(result.stdout.toString()) : undefined;
  cache.set(key, lines);
  return lines;
};

let localRoot = ROOT;

const hash = (text: string): string => new Bun.CryptoHasher("sha256").update(text).digest("hex");

export const hashBlock = (lines: ReadonlyArray<string>, first: number, last: number): string =>
  hash(lines.slice(first - 1, last).join("\n"));

export type Lock = {
  readonly tag: string;
  readonly entries: Readonly<Record<string, string>>;
  readonly local: Readonly<Record<string, string>>;
};

const stringRecord = (path: string, name: string, value: unknown): Record<string, string> => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`${path}: the lock ${name} are not an object`);
  }
  const clean: Record<string, string> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry !== "string") {
      throw new Error(`${path}: the ${name} entry ${key} is not a string`);
    }
    clean[key] = entry;
  }
  return clean;
};

export const readLock = async (path: string): Promise<Lock | undefined> => {
  const file = Bun.file(path);
  if (!(await file.exists())) return undefined;
  const parsed = (await file.json()) as unknown;
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error(`${path}: the lock is not an object`);
  }
  const { tag, entries, local } = parsed as {
    tag?: unknown;
    entries?: unknown;
    local?: unknown;
  };
  if (typeof tag !== "string") throw new Error(`${path}: the lock tag is not a string`);
  return {
    tag,
    entries: stringRecord(path, "entries", entries),
    local: local === undefined ? {} : stringRecord(path, "local", local),
  };
};

export type Verdict =
  | { readonly kind: "same"; readonly citation: Citation }
  | { readonly kind: "moved"; readonly citation: Citation; readonly to: string }
  | { readonly kind: "changed"; readonly citation: Citation }
  | { readonly kind: "missing"; readonly citation: Citation; readonly detail: string }
  | { readonly kind: "unrecorded"; readonly citation: Citation };

export const staleMessage = (lock: Lock, tag: string): string =>
  `stale: the lock records ${lock.tag}, the pin is ${tag}`;

const rangeOf = (citation: Citation): string =>
  citation.first === citation.last
    ? `${citation.path}:${citation.first}`
    : `${citation.path}:${citation.first}-${citation.last}`;

export const describeVerdict = (verdict: Verdict): string => {
  const citation = rangeOf(verdict.citation);
  switch (verdict.kind) {
    case "same":
      return `same: ${citation}`;
    case "moved":
      return `moved to ${verdict.to} (was ${citation})`;
    case "changed":
      return `changed: ${citation}`;
    case "missing":
      return `missing: ${citation} (${verdict.detail})`;
    case "unrecorded":
      return `unrecorded: ${citation}`;
  }
};

const WINDOW = 40;

const movedTo = (
  citation: Citation,
  expected: string,
  lines: ReadonlyArray<string>,
): string | undefined => {
  const length = citation.last - citation.first + 1;
  for (let distance = 1; distance <= WINDOW; distance += 1) {
    for (const first of [citation.first - distance, citation.first + distance]) {
      if (first < 1 || first + length - 1 > lines.length) continue;
      if (hashBlock(lines, first, first + length - 1) === expected)
        return `${citation.path}:${first}`;
    }
  }
  return undefined;
};

const invalidRange = (citation: Citation): boolean =>
  citation.first < 1 || citation.last < citation.first;

const invalidRangeVerdict = (citation: Citation): Verdict => ({
  kind: "missing",
  citation,
  detail: `invalid range ${citation.first}-${citation.last}`,
});

const missingVerdict = (
  citation: Citation,
  lines: ReadonlyArray<string> | undefined,
  at: string,
): Verdict =>
  lines === undefined
    ? { kind: "missing", citation, detail: `no ${citation.path} at ${at}` }
    : { kind: "missing", citation, detail: `past EOF (${lines.length} lines) at ${at}` };

const expectedOf = (lock: Lock | undefined, citation: Citation): string | undefined =>
  citation.kind === "upstream" ? lock?.entries[citation.key] : lock?.local[citation.key];

const linesAndOrigin = async (
  citation: Citation,
  repo: string,
  tag: string,
): Promise<{ readonly lines: ReadonlyArray<string> | undefined; readonly at: string }> => {
  if (citation.kind === "upstream") {
    return { lines: upstreamLines(repo, tag, citation.path), at: tag };
  }
  const file = Bun.file(`${localRoot}/${citation.path}`);
  const lines = (await file.exists()) ? splitLines(await file.text()) : undefined;
  return { lines, at: "the working tree" };
};

export const verifyCitation = async (
  citation: Citation,
  lock: Lock | undefined,
  repo: string,
  tag: string,
): Promise<Verdict> => {
  if (invalidRange(citation)) return invalidRangeVerdict(citation);
  const expected = expectedOf(lock, citation);
  if (expected === undefined) return { kind: "unrecorded", citation };
  const { lines, at } = await linesAndOrigin(citation, repo, tag);
  if (lines === undefined || citation.last > lines.length) {
    return missingVerdict(citation, lines, at);
  }
  if (hashBlock(lines, citation.first, citation.last) === expected) {
    return { kind: "same", citation };
  }
  const to = movedTo(citation, expected, lines);
  return to === undefined ? { kind: "changed", citation } : { kind: "moved", citation, to };
};

export type PageSource = { readonly page: string; readonly body: string };

export const verifyCitations = async (
  pages: ReadonlyArray<PageSource>,
  lock: Lock | undefined,
  repo: string,
  tag: string,
): Promise<ReadonlyArray<Verdict>> => {
  const verdicts: Array<Verdict> = [];
  for (const page of pages) {
    for (const citation of citationsOf(page.page, page.body)) {
      verdicts.push(await verifyCitation(citation, lock, repo, tag));
    }
  }
  return verdicts;
};

const SKIP = new Set(["_template.md", "README.md"]);

export const pagesIn = async (directory: string): Promise<ReadonlyArray<PageSource>> => {
  const pages: Array<PageSource> = [];
  for (const name of [...new Glob("*.md").scanSync(directory)].sort()) {
    if (SKIP.has(name)) continue;
    pages.push({ page: name, body: await Bun.file(`${directory}/${name}`).text() });
  }
  return pages;
};

const SIBLING_OPENCODE = `${ROOT}/../opencode`;

const resolveOpencode = (explicit: string | undefined): string => {
  if (explicit !== undefined && explicit !== "") return explicit;
  return SIBLING_OPENCODE;
};

export const OPENCODE = resolveOpencode(Bun.env.SPECTRE_OPENCODE_REPO);
export const OPENCODE_TAG = Bun.env.SPECTRE_OPENCODE_TAG ?? `v${HOST_VERSION}`;

export const checkoutMissing = (repo: string): boolean => {
  const result = Bun.spawnSync(["git", "-C", repo, "rev-parse", "--is-inside-work-tree"], {
    stdout: "ignore",
    stderr: "ignore",
  });
  return result.exitCode !== 0;
};

export const missingCheckoutLine = (command: string, tag: string): string =>
  `${command}: set SPECTRE_OPENCODE_REPO to an OpenCode ${tag} checkout`;

const DIRECTORY = `${ROOT}/docs/features`;
const LOCK = `${ROOT}/docs/citations.lock.json`;

type Options = {
  dir: string;
  lock: string;
  repo: string;
  tag: string;
  root: string;
  write: boolean;
  accept: boolean;
};

const optionValue = (args: ReadonlyArray<string>, index: number): string => {
  const value = args[index + 1];
  if (value === undefined) throw new Error(`missing value for ${args[index]}`);
  return value;
};

const optionsOf = (args: ReadonlyArray<string>): Options => {
  const options: Options = {
    dir: DIRECTORY,
    lock: LOCK,
    repo: OPENCODE,
    tag: OPENCODE_TAG,
    root: ROOT,
    write: false,
    accept: false,
  };
  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    switch (argument) {
      case "--dir":
        options.dir = optionValue(args, index);
        index += 1;
        break;
      case "--lock":
        options.lock = optionValue(args, index);
        index += 1;
        break;
      case "--repo":
        options.repo = optionValue(args, index);
        index += 1;
        break;
      case "--tag":
        options.tag = optionValue(args, index);
        index += 1;
        break;
      case "--root":
        options.root = optionValue(args, index);
        index += 1;
        break;
      case "--write":
        options.write = true;
        break;
      case "--accept":
        options.accept = true;
        break;
      default:
        throw new Error(`unknown argument: ${argument}`);
    }
  }
  return options;
};

const summarize = (verdicts: ReadonlyArray<Verdict>): Record<Verdict["kind"], number> => {
  const counts = { same: 0, moved: 0, changed: 0, missing: 0, unrecorded: 0 };
  for (const verdict of verdicts) counts[verdict.kind] += 1;
  return counts;
};

const recordEntries = async (
  pages: ReadonlyArray<PageSource>,
  repo: string,
  tag: string,
): Promise<{
  entries: Record<string, string>;
  local: Record<string, string>;
  missing: ReadonlyArray<Verdict>;
}> => {
  const entries: Record<string, string> = {};
  const local: Record<string, string> = {};
  const missing: Array<Verdict> = [];
  for (const page of pages) {
    for (const citation of citationsOf(page.page, page.body)) {
      if (invalidRange(citation)) {
        missing.push(invalidRangeVerdict(citation));
        continue;
      }
      const { lines, at } = await linesAndOrigin(citation, repo, tag);
      if (lines === undefined || citation.last > lines.length) {
        missing.push(missingVerdict(citation, lines, at));
        continue;
      }
      const target = citation.kind === "upstream" ? entries : local;
      target[citation.key] = hashBlock(lines, citation.first, citation.last);
    }
  }
  return { entries, local, missing };
};

const writeLock = async (options: Options, pages: ReadonlyArray<PageSource>): Promise<void> => {
  const existing = await readLock(options.lock);
  const comparable =
    existing === undefined
      ? undefined
      : { tag: options.tag, entries: existing.entries, local: existing.local };
  const before = summarize(await verifyCitations(pages, comparable, options.repo, options.tag));
  if (existing !== undefined && existing.tag !== options.tag) {
    console.log(`docs citations: ${staleMessage(existing, options.tag)}, rewriting the lock`);
  }
  console.log(
    `docs citations: ${pages.length} page(s): ${before.same} same, ${before.moved} moved, ${before.changed} changed, ${before.missing} missing, ${before.unrecorded} unrecorded`,
  );

  const { entries, local, missing } = await recordEntries(pages, options.repo, options.tag);
  if (missing.length > 0) {
    for (const verdict of missing) {
      console.error(
        `${verdict.citation.page}:${verdict.citation.line}: ${describeVerdict(verdict)}`,
      );
    }
    console.error(
      `docs citations: refusing to record ${missing.length} missing citation(s) at ${options.tag}`,
    );
    process.exit(1);
  }
  const lock: Lock = {
    tag: options.tag,
    entries: Object.fromEntries(
      Object.entries(entries).sort(([left], [right]) => left.localeCompare(right)),
    ),
    local: Object.fromEntries(
      Object.entries(local).sort(([left], [right]) => left.localeCompare(right)),
    ),
  };
  await Bun.write(options.lock, `${JSON.stringify(lock, null, 2)}\n`);
  console.log(
    `docs citations: wrote ${Object.keys(entries).length} upstream and ${Object.keys(local).length} local entry(ies) at ${options.tag}`,
  );
};

const main = async (): Promise<void> => {
  const options = optionsOf(process.argv.slice(2));
  localRoot = options.root;
  if (options.write && !options.accept) {
    console.error("docs citations: --write requires --accept, nothing written");
    process.exit(2);
  }
  if (!options.write && options.accept) {
    console.error("docs citations: --accept only applies with --write");
    process.exit(2);
  }

  if (checkoutMissing(options.repo)) {
    console.error(missingCheckoutLine("docs citations", options.tag));
    process.exit(1);
  }
  const pages = await pagesIn(options.dir);
  if (pages.length === 0) {
    console.error(`docs citations: no pages in ${options.dir}`);
    process.exit(1);
  }
  if (options.write) {
    await writeLock(options, pages);
    return;
  }

  const lock = await readLock(options.lock);
  const stale = lock !== undefined && lock.tag !== options.tag;
  if (stale) console.error(`docs citations: ${staleMessage(lock, options.tag)}`);
  const verdicts = await verifyCitations(pages, lock, options.repo, options.tag);
  const drift = verdicts.filter((verdict) => verdict.kind !== "same");
  if (drift.length === 0 && !stale) {
    console.log(`docs citations: ${verdicts.length} citation(s) pass at ${options.tag}`);
    return;
  }
  for (const verdict of drift) {
    console.error(`${verdict.citation.page}:${verdict.citation.line}: ${describeVerdict(verdict)}`);
  }
  console.error(
    `docs citations: ${drift.length} drifted citation(s) of ${verdicts.length} at ${options.tag}`,
  );
  process.exit(1);
};

if (import.meta.main) await main();
