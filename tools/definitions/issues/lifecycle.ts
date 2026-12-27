import { Effect } from "effect";
import type {
  CloseFields,
  CloseOutput,
  CommentFields,
  CommentOutput,
  EditFields,
  EditOutput,
  ViewOutput,
} from "./fields";
import { labelNames, normalizeState, record } from "./parsing";
import { answered, rateLimited, spawn, why } from "./spawn";

const issueFromRow = (
  row: Record<string, unknown>,
  repo: string,
  number: number,
  command: string,
): ViewOutput | string => {
  if (row.number !== number) return `${command} returned issue ${String(row.number)}`;
  if (typeof row.title !== "string" || row.title === "")
    return `${command} returned an issue without a title`;
  if (typeof row.state !== "string" || row.state === "")
    return `${command} returned an issue without a state`;
  const state = normalizeState(row.state);
  if (state !== "open" && state !== "closed")
    return `${command} returned an unknown state: ${row.state}`;
  const labels = labelNames(row.labels);
  if (labels === undefined) return `${command} returned an issue without a label list`;
  if (typeof row.body !== "string") return `${command} returned an issue without a body`;
  if (typeof row.url !== "string" || row.url === "")
    return `${command} returned an issue without a URL`;
  return {
    status: "viewed",
    repo,
    number,
    title: row.title,
    state,
    labels,
    body: row.body,
    url: row.url,
  };
};

const parseIssue = (json: string, repo: string, number: number): ViewOutput | string => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return "`gh issue view` returned output that is not JSON";
  }
  const row = record(parsed);
  if (row === undefined) return "`gh issue view` returned JSON that is not an object";
  return issueFromRow(row, repo, number, "`gh issue view`");
};

const restView = Effect.fn("spectre.issues.rest.view")(function* (
  cwd: string,
  repo: string,
  number: number,
) {
  const fetched = yield* spawn(cwd, "gh", ["api", `repos/${repo}/issues/${number}`]);
  if (!answered(fetched)) {
    return {
      ok: false as const,
      problems: `\`gh api repos/${repo}/issues/${number}\` failed: ${why(fetched)}`,
    };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(fetched.out);
  } catch {
    return { ok: false as const, problems: "`gh api` returned issue output that is not JSON" };
  }
  const row = record(parsed);
  if (row === undefined) {
    return { ok: false as const, problems: "`gh api` returned issue JSON that is not an object" };
  }
  const mapped = {
    ...row,
    url: typeof row.html_url === "string" ? row.html_url : row.url,
    body: typeof row.body === "string" ? row.body : "",
  };
  const output = issueFromRow(mapped, repo, number, "`gh api`");
  if (typeof output === "string") return { ok: false as const, problems: output };
  return { ok: true as const, output };
});

export const viewIssue = Effect.fn("spectre.issues.view")(function* (
  cwd: string,
  repo: string,
  number: number,
) {
  const viewed = yield* spawn(cwd, "gh", [
    "issue",
    "view",
    String(number),
    "--repo",
    repo,
    "--json",
    "number,title,state,labels,body,url",
  ]);
  if (!answered(viewed)) {
    if (rateLimited(viewed)) {
      const rest = yield* restView(cwd, repo, number);
      if (rest.ok) return rest;
      return {
        ok: false as const,
        problems: `\`gh issue view\` failed: ${why(viewed)}. REST fallback failed: ${rest.problems}`,
      };
    }
    return { ok: false as const, problems: `\`gh issue view\` failed: ${why(viewed)}` };
  }
  const parsed = parseIssue(viewed.out, repo, number);
  if (typeof parsed === "string") return { ok: false as const, problems: parsed };
  return { ok: true as const, output: parsed };
});

const TASK = /^(\s*[-*+]\s+\[)([ xX])(\]\s+)(.*?)(\r?)$/;

type TaskItem = {
  readonly line: number;
  readonly text: string;
  readonly checked: boolean;
};

const taskItems = (lines: ReadonlyArray<string>): ReadonlyArray<TaskItem> => {
  const items: Array<TaskItem> = [];
  for (const [index, line] of lines.entries()) {
    const match = TASK.exec(line);
    if (match === null) continue;
    const state = match[2] ?? " ";
    items.push({ line: index, text: match[4] ?? "", checked: state.toLowerCase() === "x" });
  }
  return items;
};

const itemList = (items: ReadonlyArray<TaskItem>): string =>
  items.map((item) => `"${item.text.trim()}"`).join(", ");

type ChecklistResult =
  | { readonly ok: true; readonly body: string; readonly changed: boolean }
  | { readonly ok: false; readonly problems: string };

const targetLine = (
  items: ReadonlyArray<TaskItem>,
  selector: string,
  kind: "check" | "uncheck",
): number | string => {
  const needle = selector.trim().toLowerCase();
  if (needle === "") return `\`${kind}\` selectors must not be empty`;
  const matches = items.filter((item) => item.text.toLowerCase().includes(needle));
  if (matches.length === 0) {
    return `\`${kind}\` selector "${selector}" matches no checklist item; items: ${itemList(items)}`;
  }
  if (matches.length > 1) {
    return `\`${kind}\` selector "${selector}" matches ${matches.length} checklist items; use more text: ${itemList(matches)}`;
  }
  return matches[0]?.line ?? -1;
};

type Desired = { readonly checked: boolean; readonly selector: string };

const desiredStates = (
  items: ReadonlyArray<TaskItem>,
  check: ReadonlyArray<string>,
  uncheck: ReadonlyArray<string>,
): Map<number, Desired> | string => {
  const desired = new Map<number, Desired>();
  for (const [kind, selectors, checked] of [
    ["check", check, true],
    ["uncheck", uncheck, false],
  ] as const) {
    for (const selector of selectors) {
      const line = targetLine(items, selector, kind);
      if (typeof line === "string") return line;
      const prior = desired.get(line);
      if (prior !== undefined && prior.checked !== checked) {
        return `"${selector}" (${kind}) conflicts with "${prior.selector}" on the same checklist item`;
      }
      desired.set(line, { checked, selector });
    }
  }
  return desired;
};

export const applyChecklist = (
  body: string,
  check: ReadonlyArray<string>,
  uncheck: ReadonlyArray<string>,
): ChecklistResult => {
  const lines = body.split("\n");
  const items = taskItems(lines);
  if (items.length === 0) {
    return { ok: false, problems: "the issue body has no task-list items (`- [ ] ...`)" };
  }
  const desired = desiredStates(items, check, uncheck);
  if (typeof desired === "string") return { ok: false, problems: desired };

  let changed = false;
  const next = lines.map((line, index) => {
    const want = desired.get(index);
    if (want === undefined) return line;
    const match = TASK.exec(line);
    if (match === null) return line;
    const current = (match[2] ?? " ").toLowerCase() === "x";
    if (current === want.checked) return line;
    changed = true;
    return `${match[1] ?? ""}${want.checked ? "x" : " "}${match[3] ?? ""}${match[4] ?? ""}${match[5] ?? ""}`;
  });

  return { ok: true, body: next.join("\n"), changed };
};

const editBody = Effect.fn("spectre.issues.edit.body")(function* (
  cwd: string,
  repo: string,
  number: number,
  body: string,
) {
  const edited = yield* spawn(
    cwd,
    "gh",
    ["issue", "edit", String(number), "--repo", repo, "--body-file", "-"],
    body,
  );
  if (!answered(edited)) {
    if (rateLimited(edited)) {
      const patched = yield* spawn(
        cwd,
        "gh",
        ["api", "--method", "PATCH", `repos/${repo}/issues/${number}`, "--input", "-"],
        JSON.stringify({ body }),
      );
      if (answered(patched)) return { ok: true as const };
      return {
        ok: false as const,
        problems: `\`gh issue edit\` failed: ${why(edited)}. REST fallback failed: ${why(patched)}`,
      };
    }
    return { ok: false as const, problems: `\`gh issue edit\` failed: ${why(edited)}` };
  }
  return { ok: true as const };
});

export const editIssue = Effect.fn("spectre.issues.edit")(function* (
  cwd: string,
  repo: string,
  input: EditFields,
) {
  const check = input.check ?? [];
  const uncheck = input.uncheck ?? [];
  if (input.body !== undefined && (check.length > 0 || uncheck.length > 0)) {
    return {
      ok: false as const,
      problems: "`edit` takes either `body` or `check`/`uncheck`, not both",
    };
  }
  if (input.body === undefined && check.length === 0 && uncheck.length === 0) {
    return { ok: false as const, problems: "`edit` needs `body`, `check`, or `uncheck`" };
  }

  if (input.body !== undefined) {
    const edited = yield* editBody(cwd, repo, input.number, input.body);
    if (!edited.ok) return edited;
    return {
      ok: true as const,
      output: { status: "edited" as const, repo, number: input.number } satisfies EditOutput,
    };
  }

  const current = yield* viewIssue(cwd, repo, input.number);
  if (!current.ok) return current;
  const applied = applyChecklist(current.output.body, check, uncheck);
  if (!applied.ok) return applied;
  if (!applied.changed) {
    return {
      ok: true as const,
      output: { status: "unchanged" as const, repo, number: input.number } satisfies EditOutput,
    };
  }

  const edited = yield* editBody(cwd, repo, input.number, applied.body);
  if (!edited.ok) return edited;
  return {
    ok: true as const,
    output: { status: "edited" as const, repo, number: input.number } satisfies EditOutput,
  };
});

const addComment = Effect.fn("spectre.issues.comment.add")(function* (
  cwd: string,
  repo: string,
  number: number,
  body: string,
) {
  const commented = yield* spawn(
    cwd,
    "gh",
    ["issue", "comment", String(number), "--repo", repo, "--body-file", "-"],
    body,
  );
  if (!answered(commented)) {
    if (rateLimited(commented)) {
      const posted = yield* spawn(
        cwd,
        "gh",
        ["api", "--method", "POST", `repos/${repo}/issues/${number}/comments`, "--input", "-"],
        JSON.stringify({ body }),
      );
      if (!answered(posted)) {
        return {
          ok: false as const,
          problems: `\`gh issue comment\` failed: ${why(commented)}. REST fallback failed: ${why(posted)}`,
        };
      }
      let url: unknown;
      try {
        url = record(JSON.parse(posted.out))?.html_url;
      } catch {
        url = undefined;
      }
      return {
        ok: true as const,
        output: {
          status: "commented" as const,
          repo,
          number,
          ...(typeof url === "string" ? { url } : {}),
        } satisfies CommentOutput,
      };
    }
    return { ok: false as const, problems: `\`gh issue comment\` failed: ${why(commented)}` };
  }
  const url = commented.out.match(/https?:\/\/\S+/)?.[0]?.replace(/[),.;]+$/, "");
  return {
    ok: true as const,
    output: {
      status: "commented" as const,
      repo,
      number,
      ...(url === undefined ? {} : { url }),
    } satisfies CommentOutput,
  };
});

export const commentIssue = Effect.fn("spectre.issues.comment")(function* (
  cwd: string,
  repo: string,
  input: CommentFields,
) {
  if (input.body.trim() === "") {
    return { ok: false as const, problems: "`comment` needs a non-empty `body`" };
  }
  return yield* addComment(cwd, repo, input.number, input.body);
});

const REASONS = { completed: "completed", "not-planned": "not planned" } as const;

export const closeIssue = Effect.fn("spectre.issues.close")(function* (
  cwd: string,
  repo: string,
  input: CloseFields,
) {
  const comment = input.comment?.trim();
  if (input.comment !== undefined && comment === "") {
    return { ok: false as const, problems: "`comment` must not be blank" };
  }
  const current = yield* viewIssue(cwd, repo, input.number);
  if (!current.ok) return current;

  if (current.output.state === "closed") {
    if (comment !== undefined && comment !== "") {
      const posted = yield* addComment(cwd, repo, input.number, comment);
      if (!posted.ok) return posted;
    }
    return {
      ok: true as const,
      output: {
        status: "closed" as const,
        repo,
        number: input.number,
        changed: false,
      } satisfies CloseOutput,
    };
  }

  const reason = REASONS[input.reason ?? "completed"];
  const closed = yield* spawn(cwd, "gh", [
    "issue",
    "close",
    String(input.number),
    "--repo",
    repo,
    "--reason",
    reason,
    ...(comment === undefined || comment === "" ? [] : ["--comment", comment]),
  ]);
  if (!answered(closed)) {
    if (rateLimited(closed)) {
      const patched = yield* spawn(
        cwd,
        "gh",
        ["api", "--method", "PATCH", `repos/${repo}/issues/${input.number}`, "--input", "-"],
        JSON.stringify({
          state: "closed",
          state_reason: input.reason === "not-planned" ? "not_planned" : "completed",
        }),
      );
      if (!answered(patched)) {
        return {
          ok: false as const,
          problems: `\`gh issue close\` failed: ${why(closed)}. REST fallback failed: ${why(patched)}`,
        };
      }
      if (comment !== undefined && comment !== "") {
        const posted = yield* addComment(cwd, repo, input.number, comment);
        if (!posted.ok) return posted;
      }
      return {
        ok: true as const,
        output: {
          status: "closed" as const,
          repo,
          number: input.number,
          changed: true,
        } satisfies CloseOutput,
      };
    }
    return {
      ok: false as const,
      problems: `\`gh issue close\` failed: ${why(closed)}${
        comment === undefined || comment === "" ? "" : " The closing comment may already be posted."
      }`,
    };
  }
  return {
    ok: true as const,
    output: {
      status: "closed" as const,
      repo,
      number: input.number,
      changed: true,
    } satisfies CloseOutput,
  };
});
