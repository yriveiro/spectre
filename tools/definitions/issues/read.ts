import { Effect } from "effect";
import type { LabelFields, LabelRow, SearchFields, SearchRow } from "./fields";
import { type Forge, resolveTarget } from "./forge";
import { labelNames, normalizeState, record } from "./parsing";
import { answered, rateLimited, spawn, why } from "./spawn";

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

const restRow = (
  item: unknown,
  index: number,
  withBody: boolean,
): SearchRow | string | undefined => {
  const raw = record(item);
  if (raw !== undefined && raw.pull_request !== undefined && raw.pull_request !== null)
    return undefined;
  const mapped =
    raw === undefined
      ? item
      : {
          ...raw,
          url: typeof raw.html_url === "string" ? raw.html_url : raw.url,
          body: raw.body === null ? "" : raw.body,
        };
  const baseRow = parseRow(mapped, index, "github");
  if (typeof baseRow === "string") return baseRow;
  return withBody ? withRowBody(mapped, baseRow, index, "github") : baseRow;
};

const restRows = (parsed: unknown, withBody: boolean): ReadonlyArray<SearchRow> | string => {
  const items = Array.isArray(parsed) ? parsed : record(parsed)?.items;
  if (!Array.isArray(items)) return "the REST issue list returned JSON without an issue array";

  const rows: Array<SearchRow> = [];
  for (const item of items) {
    const row = restRow(item, rows.length, withBody);
    if (typeof row === "string") return row;
    if (row !== undefined) rows.push(row);
  }
  return rows;
};

const restSearchArgs = (
  repo: string,
  query: string,
  state: "open" | "closed" | "all",
  limit: number,
): ReadonlyArray<string> => {
  if (query === "") {
    return [
      "api",
      "--method",
      "GET",
      `repos/${repo}/issues`,
      "-f",
      `state=${state}`,
      "-f",
      `per_page=${limit}`,
    ];
  }
  const qualifiers = [`repo:${repo}`, "is:issue"];
  if (state === "open") qualifiers.push("is:open");
  if (state === "closed") qualifiers.push("is:closed");
  return [
    "api",
    "--method",
    "GET",
    "search/issues",
    "-f",
    `q=${[...qualifiers, query].join(" ")}`,
    "-f",
    `per_page=${limit}`,
  ];
};

const restSearch = Effect.fn("spectre.issues.rest.search")(function* (
  cwd: string,
  repo: string,
  query: string,
  state: "open" | "closed" | "all",
  withBody: boolean,
  limit: number,
) {
  const listed = yield* spawn(cwd, "gh", restSearchArgs(repo, query, state, limit));
  if (!answered(listed)) {
    return { ok: false as const, problems: `\`gh api\` failed: ${why(listed)}` };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(listed.out);
  } catch {
    return { ok: false as const, problems: "`gh api` returned issue output that is not JSON" };
  }
  const rows = restRows(parsed, withBody);
  if (typeof rows === "string") return { ok: false as const, problems: rows };
  return {
    ok: true as const,
    output: { status: "searched" as const, repo, rows },
  };
});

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
  const state = input.state ?? "all";
  const limit = input.limit ?? DEFAULT_LIMIT;

  const target = yield* resolveTarget(cwd, input.repo);
  if (!target.ok) return target;

  const command = cli(target.target.forge);
  const listed = yield* spawn(
    cwd,
    command,
    searchArgs(target.target.forge, target.target.repo, query, state, withBody, limit),
  );
  if (!answered(listed)) {
    if (target.target.forge === "github" && rateLimited(listed)) {
      const rest = yield* restSearch(cwd, target.target.repo, query, state, withBody, limit);
      if (rest.ok) return rest;
      return {
        ok: false as const,
        problems: `\`${command} issue list\` failed: ${why(listed)}. REST fallback failed: ${rest.problems}`,
      };
    }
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
