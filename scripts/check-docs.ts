#!/usr/bin/env bun

/**
 * Validates the documentation set against `docs/TEMPLATE.md`.
 *
 * Eight checks, each one a claim the docs make about themselves:
 * 1. Frontmatter carries every required field with a legal value.
 * 2. Headings appear once and in template order.
 * 3. Section 9 holds the fixed gap table or states `None measured`.
 * 4. Every fence closes, and every Mermaid fence renders through `pele`.
 * 5. Every relative page link resolves.
 * 6. Every `path:line` and `path` L line reference resolves at HEAD or at the pin.
 * 7. A feature page stays at or under 400 lines.
 * 8. The repository prose rules hold.
 *
 * The script exits 1 on any failure. A page that cannot pass is not published.
 */

import { dirname, resolve } from "node:path";
import { Glob } from "bun";
import { render } from "pele";
import { lint } from "../tools/definitions/prose/rules";
import { HOST_VERSION } from "./host-version";

const ROOT = `${import.meta.dir}/..`;
const DIRECTORY = `${ROOT}/docs/features`;

const REQUIRED_FIELDS = [
  "feature",
  "title",
  "description",
  "status",
  "owner",
  "opencode",
  "verified",
  "issues",
] as const;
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
const GAP_COLUMNS = "| Gap | Evidence | Issue |";

type Problem = { readonly page: string; readonly line: number; readonly message: string };

const frontmatter = (
  source: string,
): { readonly values: Map<string, string>; readonly body: string } | undefined => {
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

const headingsOf = (
  body: string,
): ReadonlyArray<{ readonly text: string; readonly line: number }> => {
  const out: Array<{ text: string; line: number }> = [];
  body.split("\n").forEach((line, index) => {
    if (line.startsWith("## ")) out.push({ text: line.trim(), line: index + 1 });
  });
  return out;
};

type Fences = {
  readonly list: ReadonlyArray<{ readonly source: string; readonly line: number }>;
  readonly unclosed?: number;
};

const fencesOf = (source: string): Fences => {
  const list: Array<{ source: string; line: number }> = [];
  const lines = source.split("\n");
  let index = 0;
  while (index < lines.length) {
    const opened = /^(```|~~~)(.*)$/.exec(lines[index] ?? "");
    if (opened === null) {
      index += 1;
      continue;
    }
    const marker = opened[1] ?? "```";
    const language = (opened[2] ?? "").trim().split(/\s+/)[0] ?? "";
    let close = index + 1;
    while (close < lines.length && !(lines[close] ?? "").startsWith(marker)) close += 1;
    if (close >= lines.length) return { list, unclosed: index + 2 };
    if (language === "mermaid")
      list.push({ source: lines.slice(index + 1, close).join("\n"), line: index + 2 });
    index = close + 1;
  }
  return { list };
};

const REFERENCES = /\b(?:[\w./@-]+\/)*[\w./@-]+\.(?:ts|tsx|md|mdx|json|jsonc)\b:(?:\d+)(?:-\d+)?/g;
const L_REFERENCES = /`([^`\n]+?\.(?:ts|tsx|md|mdx|json|jsonc))`\s+L(\d+)(?:-(\d+))?/g;
const LINE_REFERENCE = /^(.+?):(\d+)(?:-(\d+))?$/;

const referencesOf = (
  source: string,
): ReadonlyArray<{ readonly text: string; readonly line: number }> => {
  const out: Array<{ text: string; line: number }> = [];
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

const OPENCODE =
  Bun.env.SPECTRE_OPENCODE_REPO ??
  "/Users/yriveiro/.local/share/opencode/repos/github.com/anomalyco/opencode@dev";
const OPENCODE_TAG = Bun.env.SPECTRE_OPENCODE_TAG ?? `v${HOST_VERSION}`;

/** A trailing newline ends the last line, it does not start a new one. */
const countLines = (text: string): number => {
  if (text === "") return 0;
  return text.endsWith("\n") ? text.split("\n").length - 1 : text.split("\n").length;
};

const lineCount = async (path: string): Promise<number | undefined> => {
  try {
    return countLines(await Bun.file(path).text());
  } catch {
    return undefined;
  }
};

/**
 * An OpenCode source citation is written `packages/...:line`, relative to the
 * host repository, because that is the path a reader follows at the pin. Count
 * it through `git show <OPENCODE_TAG>:<path>` so a moved line fails the check.
 * The tag defaults to the `@opencode/plugin` pin in `package.json`.
 */
const upstreamCount = (path: string): number | undefined => {
  const result = Bun.spawnSync(["git", "-C", OPENCODE, "show", `${OPENCODE_TAG}:${path}`], {
    stdout: "pipe",
    stderr: "ignore",
  });
  if (result.exitCode !== 0) return undefined;
  return countLines(result.stdout.toString());
};

const checkIdentity = (
  values: ReadonlyMap<string, string>,
  name: string,
): ReadonlyArray<Problem> => {
  const problems: Problem[] = [];
  for (const field of REQUIRED_FIELDS) {
    if (!values.has(field))
      problems.push({ page: name, line: 1, message: `frontmatter missing ${field}` });
  }
  const feature = values.get("feature") ?? "";
  if (feature !== name.replace(/\.md$/, "")) {
    problems.push({
      page: name,
      line: 1,
      message: `feature "${feature}" does not match the filename`,
    });
  }
  const opencode = values.get("opencode") ?? "";
  if (opencode !== OPENCODE_TAG.replace(/^v/, "")) {
    problems.push({
      page: name,
      line: 1,
      message: `opencode "${opencode}" is not ${OPENCODE_TAG}`,
    });
  }
  const issues = values.get("issues") ?? "";
  if (!/^(none|\d+(?:,\s*\d+)*)$/.test(issues)) {
    problems.push({
      page: name,
      line: 1,
      message: `issues "${issues}" is not none or a number list`,
    });
  }
  for (const field of ["title", "owner"] as const) {
    if ((values.get(field) ?? "").trim() === "") {
      problems.push({ page: name, line: 1, message: `${field} is empty` });
    }
  }
  return problems;
};

const checkStatus = (values: ReadonlyMap<string, string>, name: string): ReadonlyArray<Problem> => {
  const problems: Problem[] = [];
  const status = values.get("status") ?? "";
  if (!STATUSES.has(status)) {
    problems.push({
      page: name,
      line: 1,
      message: `status "${status}" is not built|partial|reserved`,
    });
  }
  const description = values.get("description") ?? "";
  if (description.length > MAX_DESCRIPTION) {
    problems.push({
      page: name,
      line: 1,
      message: `description is ${description.length} chars, max ${MAX_DESCRIPTION}`,
    });
  }
  return problems;
};

const checkVerified = (
  values: ReadonlyMap<string, string>,
  name: string,
): ReadonlyArray<Problem> => {
  const verified = values.get("verified") ?? "";
  const date = new Date(`${verified}T00:00:00Z`);
  const real = /^\d{4}-\d{2}-\d{2}$/.test(verified) && !Number.isNaN(date.getTime());
  if (!real || date.toISOString().slice(0, 10) !== verified) {
    return [{ page: name, line: 1, message: "verified is not a real YYYY-MM-DD date" }];
  }
  return [];
};

const checkHeadings = (body: string, name: string): ReadonlyArray<Problem> => {
  const problems: Problem[] = [];
  const headings = headingsOf(body);
  let cursor = 0;
  for (const required of HEADINGS) {
    const found = headings.findIndex(
      (heading, index) => index >= cursor && heading.text === required,
    );
    if (found === -1) {
      const duplicate = headings.some((heading) => heading.text === required);
      problems.push({
        page: name,
        line: 1,
        message: duplicate
          ? `heading "${required}" is out of order`
          : `missing heading "${required}"`,
      });
      continue;
    }
    cursor = found + 1;
  }
  for (const heading of HEADINGS) {
    if (headings.filter((candidate) => candidate.text === heading).length > 1) {
      problems.push({
        page: name,
        line: 1,
        message: `heading "${heading}" appears more than once`,
      });
    }
  }
  return problems;
};

const checkGapTable = (body: string, name: string): ReadonlyArray<Problem> => {
  const section = /^## 9\. Gaps and friction\s*$([\s\S]*?)^## 10\./m.exec(body)?.[1];
  if (section === undefined || section.includes(GAP_COLUMNS) || section.includes("None measured"))
    return [];
  return [{ page: name, line: 1, message: `section 9 is missing the ${GAP_COLUMNS} table` }];
};

const checkFences = (body: string, name: string): ReadonlyArray<Problem> => {
  const problems: Problem[] = [];
  const fences = fencesOf(body);
  if (fences.unclosed !== undefined) {
    problems.push({ page: name, line: fences.unclosed, message: "a fenced block is never closed" });
  }
  for (const fence of fences.list) {
    try {
      render(fence.source);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      problems.push({
        page: name,
        line: fence.line,
        message: `mermaid does not render through pele: ${message}`,
      });
    }
  }
  return problems;
};

const resolveRelativePageLinks = async (
  path: string,
  body: string,
  name: string,
): Promise<ReadonlyArray<Problem>> => {
  // A relative page link is a promise that the target exists. A renamed page
  // must not leave a dead link behind.
  const problems: Problem[] = [];
  const links = /\]\((?!https?:|mailto:|#|\/)([^)\s#]+\.md)(?:#[^)]*)?\)/g;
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
    const hint = isUpstream
      ? ` at ${OPENCODE_TAG} (set SPECTRE_OPENCODE_REPO to the host checkout)`
      : "";
    return {
      page: name,
      line: reference.line,
      message: `reference does not resolve${hint}: ${reference.text}`,
    };
  }
  const first = Number(match[2]);
  const last = match[3] === undefined ? first : Number(match[3]);
  if (first < 1 || last > total) {
    return {
      page: name,
      line: reference.line,
      message: `reference is past EOF (${total} lines): ${reference.text}`,
    };
  }
  return undefined;
};

const checkReferences = async (body: string, name: string): Promise<ReadonlyArray<Problem>> => {
  const checked = await Promise.all(
    referencesOf(body).map((reference) => checkReference(reference, name)),
  );
  return checked.filter((problem): problem is Problem => problem !== undefined);
};

const checkLength = (source: string, name: string): ReadonlyArray<Problem> => {
  const lines = countLines(source);
  return lines > MAX_LINES
    ? [{ page: name, line: 1, message: `${lines} lines, max ${MAX_LINES}` }]
    : [];
};

const failsPage = (finding: { readonly level: string; readonly rule: string }): boolean =>
  finding.level === "hard" || finding.rule === "present-perfect";

const checkProse = (source: string, name: string): ReadonlyArray<Problem> =>
  lint(source)
    .filter(failsPage)
    .map((finding) => ({
      page: name,
      line: finding.line,
      message: `${finding.rule}: ${finding.why}`,
    }));

const checkPage = async (path: string, name: string): Promise<ReadonlyArray<Problem>> => {
  const source = await Bun.file(path).text();
  const parsed = frontmatter(source);
  if (parsed === undefined) return [{ page: name, line: 1, message: "missing frontmatter" }];
  return [
    ...checkIdentity(parsed.values, name),
    ...checkStatus(parsed.values, name),
    ...checkVerified(parsed.values, name),
    ...checkHeadings(parsed.body, name),
    ...checkGapTable(parsed.body, name),
    ...checkSections(parsed.body, name),
    ...checkFences(parsed.body, name),
    ...(await resolveRelativePageLinks(path, parsed.body, name)),
    ...(await checkReferences(parsed.body, name)),
    ...checkLength(source, name),
    ...checkProse(source, name),
  ];
};

const checkSections = (body: string, name: string): ReadonlyArray<Problem> => {
  const problems: Problem[] = [];
  const section3 = /^## 3\. How it integrates with OpenCode\s*$([\s\S]*?)^## 4\./m.exec(body)?.[1];
  if (section3 !== undefined && !section3.includes("ctx.") && !section3.includes("context.")) {
    problems.push({
      page: name,
      line: 1,
      message: "section 3 names no ctx.* or context.* contract",
    });
  }
  const section8 = /^## 8\. Evidence\s*$([\s\S]*?)^## 9\./m.exec(body)?.[1];
  if (section8 !== undefined && !section8.includes("```")) {
    problems.push({ page: name, line: 1, message: "section 8 holds no fenced probe" });
  }
  return problems;
};

const checkSupportPage = async (path: string, name: string): Promise<ReadonlyArray<Problem>> => {
  const source = await Bun.file(path).text();
  return [
    ...checkFences(source, name),
    ...(await resolveRelativePageLinks(path, source, name)),
    ...(await checkReferences(source, name)),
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
          .filter((file) => file !== "_template.md" && file !== "README.md")
          .map((file) => `${DIRECTORY}/${file}`);
  if (paths.length === 0) {
    console.error("docs check: no pages in docs/features");
    process.exit(1);
  }
  const all: Problem[] = [];
  for (const path of [...paths].sort()) {
    const name = path.slice(path.lastIndexOf("/") + 1);
    const problems = name.endsWith(".references.md")
      ? await checkSupportPage(path, name)
      : await checkPage(path, name);
    all.push(...problems);
  }
  if (all.length === 0) {
    console.log(
      `docs check: ${paths.length} page(s) pass frontmatter, headings, gap tables, mermaid, links, references, length, and prose`,
    );
    return;
  }
  for (const problem of all) console.error(`${problem.page}:${problem.line}: ${problem.message}`);
  console.error(`docs check: ${all.length} problem(s) across ${paths.length} page(s)`);
  process.exit(1);
};

await main();
