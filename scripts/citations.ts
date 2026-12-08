#!/usr/bin/env bun

/**
 * Records and verifies the OpenCode line citations in `docs/features`.
 *
 * A citation such as `packages/core/src/tool.ts:120-140` is a claim about the
 * host source at the pin. `check-docs.ts` proves the line exists; this script
 * proves the line is the code the page meant. The first run records a sha256
 * of the cited block at the lock tag; every later run compares the bytes at
 * the cited line and reports `same`, `moved`, `changed`, `missing`,
 * `unrecorded`, or `stale`.
 *
 * `--write` rewrites the lock and refuses unless `--accept` says the drift is
 * intended. `--write` never records a citation that is absent or past EOF.
 */

import { Glob } from "bun";
import { HOST_VERSION } from "./host-version";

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

export type Citation = {
  readonly page: string;
  readonly path: string;
  readonly first: number;
  readonly last: number;
  readonly line: number;
  readonly key: string;
};

const citationOf = (page: string, reference: Reference): Citation | undefined => {
  const match = LINE_REFERENCE.exec(reference.text);
  if (match === null) return undefined;
  const path = match[1] ?? "";
  if (!isUpstream(path)) return undefined;
  const first = Number(match[2]);
  const last = match[3] === undefined ? first : Number(match[3]);
  return {
    page,
    path,
    first,
    last,
    line: reference.line,
    key: `${page}|${path}:${first}-${last}`,
  };
};

export const citationsOf = (page: string, body: string): ReadonlyArray<Citation> => {
  const seen = new Set<string>();
  const out: Array<Citation> = [];
  for (const reference of referencesOf(body)) {
    const citation = citationOf(page, reference);
    if (citation === undefined || seen.has(citation.key)) continue;
    seen.add(citation.key);
    out.push(citation);
  }
  return out;
};

const splitLines = (text: string): Array<string> => {
  if (text === "") return [];
  const lines = text.split("\n");
  if (lines[lines.length - 1] === "") lines.pop();
  return lines;
};

const cache = new Map<string, ReadonlyArray<string> | undefined>();

/**
 * The cited file at `tag`, or `undefined` when the tag has no such path. One
 * `git show` per repository, tag, and path: a page repeats the same citation.
 */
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

const hash = (text: string): string => new Bun.CryptoHasher("sha256").update(text).digest("hex");

export const hashBlock = (lines: ReadonlyArray<string>, first: number, last: number): string =>
  hash(lines.slice(first - 1, last).join("\n"));

export type Lock = {
  readonly tag: string;
  readonly entries: Readonly<Record<string, string>>;
};

export const readLock = async (path: string): Promise<Lock | undefined> => {
  const file = Bun.file(path);
  if (!(await file.exists())) return undefined;
  const parsed = (await file.json()) as unknown;
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error(`${path}: the lock is not an object`);
  }
  const { tag, entries } = parsed as { tag?: unknown; entries?: unknown };
  if (typeof tag !== "string") throw new Error(`${path}: the lock tag is not a string`);
  if (typeof entries !== "object" || entries === null || Array.isArray(entries)) {
    throw new Error(`${path}: the lock entries are not an object`);
  }
  const clean: Record<string, string> = {};
  for (const [key, value] of Object.entries(entries)) {
    if (typeof value !== "string") throw new Error(`${path}: the entry ${key} is not a string`);
    clean[key] = value;
  }
  return { tag, entries: clean };
};

export type Verdict =
  | { readonly kind: "same"; readonly citation: Citation }
  | { readonly kind: "moved"; readonly citation: Citation; readonly to: string }
  | { readonly kind: "changed"; readonly citation: Citation }
  | { readonly kind: "missing"; readonly citation: Citation; readonly detail: string }
  | { readonly kind: "unrecorded"; readonly citation: Citation }
  | {
      readonly kind: "stale";
      readonly citation: Citation;
      readonly lockTag: string;
      readonly tag: string;
    };

export const describeVerdict = (verdict: Verdict): string => {
  const { path, first, last } = verdict.citation;
  const citation = `${path}:${first}-${last}`;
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
    case "stale":
      return `stale: the lock records ${verdict.lockTag}, the pin is ${verdict.tag}`;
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
  tag: string,
): Verdict =>
  lines === undefined
    ? { kind: "missing", citation, detail: `no ${citation.path} at ${tag}` }
    : { kind: "missing", citation, detail: `past EOF (${lines.length} lines) at ${tag}` };

export const verifyCitation = (
  citation: Citation,
  lock: Lock | undefined,
  repo: string,
  tag: string,
): Verdict => {
  if (lock !== undefined && lock.tag !== tag) {
    return { kind: "stale", citation, lockTag: lock.tag, tag };
  }
  if (invalidRange(citation)) return invalidRangeVerdict(citation);
  const expected = lock?.entries[citation.key];
  if (expected === undefined) return { kind: "unrecorded", citation };
  const lines = upstreamLines(repo, tag, citation.path);
  if (lines === undefined || citation.last > lines.length) {
    return missingVerdict(citation, lines, tag);
  }
  if (hashBlock(lines, citation.first, citation.last) === expected) {
    return { kind: "same", citation };
  }
  const to = movedTo(citation, expected, lines);
  return to === undefined ? { kind: "changed", citation } : { kind: "moved", citation, to };
};

export type PageSource = { readonly page: string; readonly body: string };

export const verifyCitations = (
  pages: ReadonlyArray<PageSource>,
  lock: Lock | undefined,
  repo: string,
  tag: string,
): ReadonlyArray<Verdict> =>
  pages.flatMap((page) =>
    citationsOf(page.page, page.body).map((citation) => verifyCitation(citation, lock, repo, tag)),
  );

const SKIP = new Set(["_template.md", "README.md"]);

export const pagesIn = async (directory: string): Promise<ReadonlyArray<PageSource>> => {
  const pages: Array<PageSource> = [];
  for (const name of [...new Glob("*.md").scanSync(directory)].sort()) {
    if (SKIP.has(name)) continue;
    pages.push({ page: name, body: await Bun.file(`${directory}/${name}`).text() });
  }
  return pages;
};

export const OPENCODE =
  Bun.env.SPECTRE_OPENCODE_REPO ??
  "/Users/yriveiro/.local/share/opencode/repos/github.com/anomalyco/opencode@dev";
export const OPENCODE_TAG = Bun.env.SPECTRE_OPENCODE_TAG ?? `v${HOST_VERSION}`;

const ROOT = `${import.meta.dir}/..`;
const DIRECTORY = `${ROOT}/docs/features`;
const LOCK = `${ROOT}/docs/citations.lock.json`;

type Options = {
  dir: string;
  lock: string;
  repo: string;
  tag: string;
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
  const counts = { same: 0, moved: 0, changed: 0, missing: 0, unrecorded: 0, stale: 0 };
  for (const verdict of verdicts) counts[verdict.kind] += 1;
  return counts;
};

const writeLock = async (options: Options, pages: ReadonlyArray<PageSource>): Promise<void> => {
  const existing = await readLock(options.lock);
  const comparable =
    existing === undefined ? undefined : { tag: options.tag, entries: existing.entries };
  const before = summarize(verifyCitations(pages, comparable, options.repo, options.tag));
  console.log(
    `docs citations: ${pages.length} page(s): ${before.same} same, ${before.moved} moved, ${before.changed} changed, ${before.missing} missing, ${before.unrecorded} unrecorded, ${before.stale} stale`,
  );

  const entries: Record<string, string> = {};
  const missing: Array<Verdict> = [];
  for (const page of pages) {
    for (const citation of citationsOf(page.page, page.body)) {
      if (invalidRange(citation)) {
        missing.push(invalidRangeVerdict(citation));
        continue;
      }
      const lines = upstreamLines(options.repo, options.tag, citation.path);
      if (lines === undefined || citation.last > lines.length) {
        missing.push(missingVerdict(citation, lines, options.tag));
        continue;
      }
      entries[citation.key] = hashBlock(lines, citation.first, citation.last);
    }
  }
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
  };
  await Bun.write(options.lock, `${JSON.stringify(lock, null, 2)}\n`);
  console.log(`docs citations: wrote ${Object.keys(entries).length} entry(ies) at ${options.tag}`);
};

const main = async (): Promise<void> => {
  const options = optionsOf(process.argv.slice(2));
  if (options.write && !options.accept) {
    console.error("docs citations: --write requires --accept, nothing written");
    process.exit(2);
  }
  if (!options.write && options.accept) {
    console.error("docs citations: --accept only applies with --write");
    process.exit(2);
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
  const verdicts = verifyCitations(pages, lock, options.repo, options.tag);
  const drift = verdicts.filter((verdict) => verdict.kind !== "same");
  if (drift.length === 0) {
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
