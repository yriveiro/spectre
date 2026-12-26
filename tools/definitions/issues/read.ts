import { Effect } from "effect";
import type { LabelFields, LabelRow, SearchFields, SearchRow } from "./fields";
import { type Forge, resolveTarget } from "./forge";
import { labelNames, normalizeState, record } from "./parsing";
import { answered, spawn, why } from "./spawn";

const DEFAULT_LIMIT = 30;
const LABEL_LIMIT = 100;

type SearchRequest = Pick<SearchFields, "repo" | "query" | "state" | "withBody" | "limit">;
type LabelRequest = Pick<LabelFields, "repo" | "limit">;

const cli = (forge: Forge): "gh" | "glab" => (forge === "github" ? "gh" : "glab");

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

const withRowBody = (
  item: unknown,
  row: SearchRow,
  index: number,
  forge: Forge,
): SearchRow | string => {
  const raw = record(item);
  const body = raw === undefined ? undefined : forge === "github" ? raw.body : raw.description;
  if (typeof body !== "string") return `issue row ${index + 1} has no body`;
  return { ...row, body };
};

const parseRows = (
  json: string,
  forge: Forge,
  withBody: boolean,
): ReadonlyArray<SearchRow> | string => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return "the issue list returned output that is not JSON";
  }
  if (!Array.isArray(parsed)) return "the issue list returned JSON that is not an array";

  const rows: Array<SearchRow> = [];
  for (const [index, item] of parsed.entries()) {
    const baseRow = parseRow(item, index, forge);
    if (typeof baseRow === "string") return baseRow;
    const row = withBody ? withRowBody(item, baseRow, index, forge) : baseRow;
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
  withBody: boolean,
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
        ...(query === "" ? [] : ["--search", query]),
        "--limit",
        String(limit),
        "--json",
        withBody ? "number,title,state,labels,url,body" : "number,title,state,labels,url",
      ]
    : [
        "issue",
        "list",
        "--repo",
        repo,
        ...(state === "all" ? ["--all"] : state === "closed" ? ["--closed"] : []),
        ...(query === "" ? [] : ["--search", query]),
        "--per-page",
        String(limit),
        "--output",
        "json",
      ];

export const searchIssues = Effect.fn("spectre.issues.search")(function* (
  cwd: string,
  input: SearchRequest,
) {
  const query = input.query?.trim() ?? "";
  const withBody = input.withBody === true;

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
      withBody,
      input.limit ?? DEFAULT_LIMIT,
    ),
  );
  if (!answered(listed)) {
    return { ok: false as const, problems: `\`${command} issue list\` failed: ${why(listed)}` };
  }

  const rows = parseRows(listed.out, target.target.forge, withBody);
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
