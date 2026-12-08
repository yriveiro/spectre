#!/usr/bin/env bun
/**
 * Validates the documentation set against `docs/TEMPLATE.md`.
 *
 * Four checks, each one a claim the docs make about themselves:
 * 1. Frontmatter carries every required field with a legal value.
 * 2. Headings appear once and in template order.
 * 3. Every Mermaid fence renders through `pele`, the same renderer a canvas uses.
 * 4. Every `path:line` reference resolves to a file that exists and has that line.
 *
 * The script exits 1 on any failure. A page that cannot pass is not published.
 */

import { Glob } from "bun";
import { dirname, resolve } from "node:path";
import { render } from "pele";
import { lint } from "../tools/definitions/prose/rules";

const ROOT = `${import.meta.dir}/..`;
const DIRECTORY = `${ROOT}/docs/features`;

const REQUIRED_FIELDS = ["feature", "title", "description", "status", "owner", "opencode", "verified", "issues"] as const;
const STATUSES = new Set(["built", "partial", "reserved"]);

const HEADINGS = [
  "## At a glance",
  "## 1. Problem",
  "## 2. Mental model",
  "## 3. How it integrates with OpenCode",
  "## 4. Using it",
  "## 5. Contract",
  "## 6. Lifecycle",
  "## 7. Failure modes",
  "## 8. Evidence",
  "## 9. Gaps and friction",
  "## 10. References",
] as const;

const MAX_LINES = 400;
const MAX_DESCRIPTION = 140;

type Problem = { readonly page: string; readonly line: number; readonly message: string };

const frontmatter = (source: string): { readonly values: Map<string, string>; readonly body: string } | undefined => {
  const match = /^---\n([\s\S]*?)\n---\n/.exec(source);
  if (match === null) return undefined;
  const values = new Map<string, string>();
  for (const raw of (match[1] ?? "").split("\n")) {
    const at = raw.indexOf(":");
    if (at === -1) continue;
    values.set(raw.slice(0, at).trim(), raw.slice(at + 1).trim());
  }
  return { values, body: source.slice(match[0].length) };
};

const headingsOf = (body: string): ReadonlyArray<{ readonly text: string; readonly line: number }> => {
  const out: Array<{ text: string; line: number }> = [];
  body.split("\n").forEach((line, index) => {
    if (line.startsWith("## ")) out.push({ text: line.trim(), line: index + 1 });
  });
  return out;
};

const fencesOf = (source: string): ReadonlyArray<{ readonly source: string; readonly line: number }> => {
  const out: Array<{ source: string; line: number }> = [];
  const lines = source.split("\n");
  let open = false;
  let start = 0;
  let language = "";
  let buffer: Array<string> = [];
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? "";
    const marker = /^(```|~~~)(.*)$/.exec(line);
    if (!open) {
      if (marker === null) continue;
      open = true;
      start = index + 2;
      language = (marker[2] ?? "").trim().split(/\s+/)[0] ?? "";
      buffer = [];
      continue;
    }
    if (line.startsWith("```") || line.startsWith("~~~")) {
      if (language === "mermaid") out.push({ source: buffer.join("\n"), line: start });
      open = false;
      continue;
    }
    buffer.push(line);
  }
  return out;
};

const REFERENCES = /\b(?:[\w./@-]+\/)*[\w./@-]+\.(?:ts|tsx|md|mdx|json|jsonc)\b:(?:\d+)(?:-\d+)?/g;
const LINE_REFERENCE = /^(.+?):(\d+)(?:-(\d+))?$/;

const referencesOf = (source: string): ReadonlyArray<{ readonly text: string; readonly line: number }> => {
  const out: Array<{ text: string; line: number }> = [];
  source.split("\n").forEach((line, index) => {
    for (const match of line.matchAll(REFERENCES)) {
      out.push({ text: match[0], line: index + 1 });
    }
  });
  return out;
};

const OPENCODE = "/Users/yriveiro/.local/share/opencode/repos/github.com/anomalyco/opencode@dev";
const OPENCODE_TAG = "v2.4.5";

const lineCount = async (path: string): Promise<number | undefined> => {
  try {
    const text = await Bun.file(path).text();
    return text.split("\n").length;
  } catch {
    return undefined;
  }
};

/**
 * An OpenCode source citation is written `packages/...:line`, relative to the
 * host repository, because that is the path a reader follows at the pin. Count
 * it through `git show v2.4.5:<path>` so a moved line fails the check.
 */
const upstreamCount = (path: string): number | undefined => {
  const result = Bun.spawnSync(["git", "-C", OPENCODE, "show", `${OPENCODE_TAG}:${path}`], {
    stdout: "pipe",
    stderr: "ignore",
  });
  if (result.exitCode !== 0) return undefined;
  return result.stdout.toString().split("\n").length;
};

const checkFrontmatter = (values: ReadonlyMap<string, string>, name: string): ReadonlyArray<Problem> => {
  const problems: Problem[] = [];
  for (const field of REQUIRED_FIELDS) {
    if (!values.has(field)) problems.push({ page: name, line: 1, message: `frontmatter missing ${field}` });
  }
  const status = values.get("status") ?? "";
  if (!STATUSES.has(status)) {
    problems.push({ page: name, line: 1, message: `status "${status}" is not built|partial|reserved` });
  }
  const description = values.get("description") ?? "";
  if (description.length > MAX_DESCRIPTION) {
    problems.push({ page: name, line: 1, message: `description is ${description.length} chars, max ${MAX_DESCRIPTION}` });
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(values.get("verified") ?? "")) {
    problems.push({ page: name, line: 1, message: "verified is not YYYY-MM-DD" });
  }
  return problems;
};

const checkHeadings = (body: string, name: string): ReadonlyArray<Problem> => {
  const problems: Problem[] = [];
  const headings = headingsOf(body);
  let cursor = 0;
  for (const required of HEADINGS) {
    const found = headings.findIndex((heading, index) => index >= cursor && heading.text === required);
    if (found === -1) {
      const duplicate = headings.some((heading) => heading.text === required);
      problems.push({
        page: name,
        line: 1,
        message: duplicate ? `heading "${required}" is out of order` : `missing heading "${required}"`,
      });
      continue;
    }
    cursor = found + 1;
  }
  for (const heading of HEADINGS) {
    if (headings.filter((candidate) => candidate.text === heading).length > 1) {
      problems.push({ page: name, line: 1, message: `heading "${heading}" appears more than once` });
    }
  }
  return problems;
};

const checkGapTable = (body: string, name: string): ReadonlyArray<Problem> => {
  // The gap table is the hand-off to the issue tracker. Its columns are fixed
  // so an issue number has one place to live.
  const section = /^## 9\. Gaps and friction\s*$([\s\S]*?)^## 10\./m.exec(body)?.[1];
  if (section === undefined || section.includes("| Gap | Evidence | Issue |") || section.includes("None measured")) {
    return [];
  }
  return [{ page: name, line: 1, message: "section 9 is missing the `| Gap | Evidence | Issue |` table" }];
};

const checkFences = (body: string, name: string): ReadonlyArray<Problem> => {
  const problems: Problem[] = [];
  for (const fence of fencesOf(body)) {
    try {
      render(fence.source);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      problems.push({ page: name, line: fence.line, message: `mermaid does not render through pele: ${message}` });
    }
  }
  return problems;
};

const checkLinks = async (path: string, body: string, name: string): Promise<ReadonlyArray<Problem>> => {
  // A relative page link is a promise that the target exists. A renamed page
  // must not leave a dead link behind.
  const problems: Problem[] = [];
  const links = /\]\((\.{1,2}\/[^)\s#]+\.md)(?:#[^)]*)?\)/g;
  for (const match of body.matchAll(links)) {
    const target = resolve(dirname(path), match[1] ?? "");
    if (!(await Bun.file(target).exists())) {
      const line = body.slice(0, match.index ?? 0).split("\n").length;
      problems.push({ page: name, line, message: `link does not resolve: ${match[1]}` });
    }
  }
  return problems;
};

const checkReference = async (
  reference: { readonly text: string; readonly line: number },
  name: string,
): Promise<Problem | undefined> => {
  const match = LINE_REFERENCE.exec(reference.text);
  if (match === null) return undefined;
  const local = await lineCount(`${ROOT}/${match[1]}`);
  const isUpstream = /^(?:packages|sdks|services)\//.test(match[1] ?? "");
  const upstream = local === undefined && isUpstream ? upstreamCount(match[1] ?? "") : undefined;
  const total = local ?? upstream;
  if (total === undefined) {
    return { page: name, line: reference.line, message: `reference does not resolve: ${reference.text}` };
  }
  const first = Number(match[2]);
  const last = match[3] === undefined ? first : Number(match[3]);
  if (first < 1 || last > total) {
    return { page: name, line: reference.line, message: `reference is past EOF (${total} lines): ${reference.text}` };
  }
  return undefined;
};

const checkReferences = async (body: string, name: string): Promise<ReadonlyArray<Problem>> => {
  const checked = await Promise.all(referencesOf(body).map((reference) => checkReference(reference, name)));
  return checked.filter((problem): problem is Problem => problem !== undefined);
};

const checkLength = (source: string, name: string): ReadonlyArray<Problem> => {
  const lines = source.split("\n").length;
  return lines > MAX_LINES ? [{ page: name, line: 1, message: `${lines} lines, max ${MAX_LINES}` }] : [];
};

const checkProse = (source: string, name: string): ReadonlyArray<Problem> => {
  // The same prose gate the repository runs over every Markdown file. A hard
  // finding fails the page. Present perfect is advisory to the tool and pinned
  // to zero by `test/tools/prose.test.ts`, so it fails here too. Passive voice
  // stays counted, because the house style uses it to state a fact about code.
  return lint(source)
    .filter((finding) => finding.level === "hard" || finding.rule === "present-perfect")
    .map((finding) => ({ page: name, line: finding.line, message: `${finding.rule}: ${finding.why}` }));
};

const checkPage = async (path: string, name: string): Promise<ReadonlyArray<Problem>> => {
  const source = await Bun.file(path).text();
  const parsed = frontmatter(source);
  if (parsed === undefined) return [{ page: name, line: 1, message: "missing frontmatter" }];
  return [
    ...checkFrontmatter(parsed.values, name),
    ...checkHeadings(parsed.body, name),
    ...checkGapTable(parsed.body, name),
    ...checkFences(parsed.body, name),
    ...(await checkLinks(path, parsed.body, name)),
    ...(await checkReferences(parsed.body, name)),
    ...checkLength(source, name),
    ...checkProse(source, name),
  ];
};

const main = async (): Promise<void> => {
  const named = process.argv.slice(2).filter((argument) => argument.endsWith(".md"));
  const paths =
    named.length > 0
      ? named.map((argument) => {
          if (argument.startsWith("/")) return argument;
          if (argument.includes("/")) return `${ROOT}/${argument.replace(/^\.\//, "")}`;
          return `${DIRECTORY}/${argument}`;
        })
      : [...new Glob("*.md").scanSync(DIRECTORY)]
          .filter((file) => file !== "_template.md" && file !== "README.md" && !file.endsWith(".references.md"))
          .map((file) => `${DIRECTORY}/${file}`);
  if (paths.length === 0) {
    console.error("docs check: no pages in docs/features");
    process.exit(1);
  }
  const all: Problem[] = [];
  for (const path of [...paths].sort()) {
    const name = path.slice(path.lastIndexOf("/") + 1);
    const problems = await checkPage(path, name);
    all.push(...problems);
  }
  if (all.length === 0) {
    console.log(`docs check: ${paths.length} page(s) pass frontmatter, structure, mermaid, and references`);
    return;
  }
  for (const problem of all) console.error(`${problem.page}:${problem.line}: ${problem.message}`);
  console.error(`docs check: ${all.length} problem(s) across ${paths.length} page(s)`);
  process.exit(1);
};

await main();
