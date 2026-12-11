import { Effect } from "effect";
import type { Fields, LabelRow, SearchRow } from "./fields";
import { type Forge, resolveTarget } from "./forge";
import { answered, spawn, why } from "./spawn";

const DEFAULT_LIMIT = 30;
const LABEL_LIMIT = 100;

type SearchRequest = Pick<Fields, "repo" | "query" | "state" | "limit">;
type LabelRequest = Pick<Fields, "repo" | "limit">;

export type Result<T> =
  | { readonly ok: true; readonly output: T }
  | { readonly ok: false; readonly problems: string };

const cli = (forge: Forge): "gh" | "glab" => (forge === "github" ? "gh" : "glab");

const record = (value: unknown): Record<string, unknown> | undefined =>
  value !== null && typeof value === "object" ? (value as Record<string, unknown>) : undefined;

const labelNames = (value: unknown): ReadonlyArray<string> | undefined => {
  if (!Array.isArray(value)) return undefined;
  const names: Array<string> = [];
  for (const item of value) {
    if (typeof item === "string") {
      names.push(item);
      continue;
    }
    const row = record(item);
    if (row !== undefined && typeof row.name === "string") {
      names.push(row.name);
      continue;
    }
    return undefined;
  }
  return names;
};

const normalizeState = (value: string): string => {
  const state = value.toLowerCase();
  return state === "opened" ? "open" : state;
};

const parseRow = (item: unknown, index: number, forge: Forge): SearchRow | string => {
  const row = record(item);
  if (row === undefined) return `issue row ${index + 1} is not an object`;

  const number = forge === "github" ? row.number : row.iid;
  const url = forge === "github" ? row.url : row.web_url;
  const labels = labelNames(row.labels);
  if (typeof number !== "number" || !Number.isInteger(number)) {
    return `issue row ${index + 1} has no issue number`;
  }
  if (typeof row.title !== "string" || row.title === "") {
    return `issue row ${index + 1} has no title`;
  }
  if (typeof row.state !== "string" || row.state === "") {
    return `issue row ${index + 1} has no state`;
  }
  if (labels === undefined) return `issue row ${index + 1} has no label list`;
  if (typeof url !== "string" || url === "") return `issue row ${index + 1} has no URL`;

  return {
    number,
    title: row.title,
    state: normalizeState(row.state),
    labels,
    url,
  };
};

const parseRows = (json: string, forge: Forge): ReadonlyArray<SearchRow> | string => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return "the issue list returned output that is not JSON";
  }
  if (!Array.isArray(parsed)) return "the issue list returned JSON that is not an array";

  const rows: Array<SearchRow> = [];
  for (const [index, item] of parsed.entries()) {
    const row = parseRow(item, index, forge);
    if (typeof row === "string") return row;
    rows.push(row);
  }
  return rows;
};

const parseLabels = (json: string): ReadonlyArray<LabelRow> | string => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return "the label list returned output that is not JSON";
  }
  if (!Array.isArray(parsed)) return "the label list returned JSON that is not an array";

  const labels: Array<LabelRow> = [];
  for (const [index, item] of parsed.entries()) {
    const row = record(item);
    if (row === undefined || typeof row.name !== "string" || row.name === "") {
      return `label row ${index + 1} has no name`;
    }
    labels.push({
      name: row.name,
      description: typeof row.description === "string" ? row.description : "",
      color: typeof row.color === "string" ? row.color.replace(/^#/, "") : "",
    });
  }
  return labels;
};

const searchArgs = (
  forge: Forge,
  repo: string,
  query: string,
  state: "open" | "closed" | "all",
  limit: number,
): ReadonlyArray<string> =>
  forge === "github"
    ? [
        "issue",
        "list",
        "--repo",
        repo,
        "--state",
        state,
        "--search",
        query,
        "--limit",
        String(limit),
        "--json",
        "number,title,state,labels,url",
      ]
    : [
        "issue",
        "list",
        "--repo",
        repo,
        ...(state === "all" ? ["--all"] : state === "closed" ? ["--closed"] : []),
        "--search",
        query,
        "--per-page",
        String(limit),
        "--output",
        "json",
      ];

export const searchIssues = Effect.fn("spectre.issues.search")(function* (
  cwd: string,
  input: SearchRequest,
) {
  const query = input.query?.trim();
  if (query === undefined || query === "") {
    return { ok: false as const, problems: "`search` needs a non-empty `query`" };
  }

  const target = yield* resolveTarget(cwd, input.repo);
  if (!target.ok) return target;

  const command = cli(target.target.forge);
  const listed = yield* spawn(
    cwd,
    command,
    searchArgs(
      target.target.forge,
      target.target.repo,
      query,
      input.state ?? "all",
      input.limit ?? DEFAULT_LIMIT,
    ),
  );
  if (!answered(listed)) {
    return { ok: false as const, problems: `\`${command} issue list\` failed: ${why(listed)}` };
  }

  const rows = parseRows(listed.out, target.target.forge);
  if (typeof rows === "string") return { ok: false as const, problems: rows };

  return {
    ok: true as const,
    output: { status: "searched" as const, repo: target.target.repo, rows },
  };
});

const labelArgs = (forge: Forge, repo: string, limit: number): ReadonlyArray<string> =>
  forge === "github"
    ? [
        "label",
        "list",
        "--repo",
        repo,
        "--limit",
        String(limit),
        "--json",
        "name,description,color",
      ]
    : ["label", "list", "--repo", repo, "--per-page", String(limit), "--output", "json"];

export const listLabels = Effect.fn("spectre.issues.labels")(function* (
  cwd: string,
  input: LabelRequest,
) {
  const target = yield* resolveTarget(cwd, input.repo);
  if (!target.ok) return target;

  const command = cli(target.target.forge);
  const listed = yield* spawn(
    cwd,
    command,
    labelArgs(target.target.forge, target.target.repo, input.limit ?? LABEL_LIMIT),
  );
  if (!answered(listed)) {
    return { ok: false as const, problems: `\`${command} label list\` failed: ${why(listed)}` };
  }

  const labels = parseLabels(listed.out);
  if (typeof labels === "string") return { ok: false as const, problems: labels };

  return {
    ok: true as const,
    output: { status: "listed" as const, repo: target.target.repo, labels },
  };
});
