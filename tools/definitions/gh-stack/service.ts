import { Effect, Schema } from "effect";
import { Process } from "#tools/process";

export const Input = Schema.Union([
  Schema.Struct({ action: Schema.Literals(["inspect"]), cwd: Schema.optionalKey(Schema.String) }),
  Schema.Struct({
    action: Schema.Literals(["init"]),
    cwd: Schema.optionalKey(Schema.String),
    branch: Schema.String,
    base: Schema.optionalKey(Schema.String),
  }),
  Schema.Struct({
    action: Schema.Literals(["add"]),
    cwd: Schema.optionalKey(Schema.String),
    branch: Schema.String,
    commit: Schema.optionalKey(Schema.Struct({ message: Schema.String, stageAll: Schema.Boolean })),
  }),
  Schema.Struct({
    action: Schema.Literals(["checkout"]),
    cwd: Schema.optionalKey(Schema.String),
    target: Schema.String,
  }),
  Schema.Struct({
    action: Schema.Literals(["navigate"]),
    cwd: Schema.optionalKey(Schema.String),
    to: Schema.Literals(["up", "down", "top", "bottom", "trunk", "switch"]),
    branch: Schema.optionalKey(Schema.String),
  }),
  Schema.Struct({
    action: Schema.Literals(["sync", "rebase", "push"]),
    cwd: Schema.optionalKey(Schema.String),
  }),
]);

export type GhStackInput = typeof Input.Type;

const Branch = Schema.Struct({
  name: Schema.String,
  base: Schema.String,
  head: Schema.optionalKey(Schema.String),
  isCurrent: Schema.Boolean,
  isMerged: Schema.Boolean,
  isQueued: Schema.Boolean,
  needsRebase: Schema.Boolean,
  pr: Schema.optionalKey(
    Schema.Struct({
      number: Schema.Number,
      url: Schema.String,
      state: Schema.String,
    }),
  ),
});

const ActionName = Schema.Literals([
  "inspect",
  "init",
  "add",
  "checkout",
  "navigate",
  "sync",
  "rebase",
  "push",
]);

export const Output = Schema.Union([
  Schema.Struct({
    status: Schema.Literals(["inspected"]),
    trunk: Schema.String,
    currentBranch: Schema.String,
    branches: Schema.Array(Branch),
  }),
  Schema.Struct({
    status: Schema.Literals(["ok"]),
    action: ActionName,
    exitCode: Schema.Number,
    detail: Schema.optionalKey(Schema.String),
  }),
  Schema.Struct({ status: Schema.Literals(["unavailable"]), problems: Schema.String }),
  Schema.Struct({
    status: Schema.Literals(["refused"]),
    reason: Schema.Literals([
      "not-in-stack",
      "disambiguation",
      "locked",
      "rebase-in-progress",
      "modify-recovery",
      "precondition",
      "invalid-target",
    ]),
    problems: Schema.String,
  }),
  Schema.Struct({ status: Schema.Literals(["conflict"]), problems: Schema.String }),
  Schema.Struct({
    status: Schema.Literals(["failed"]),
    problems: Schema.String,
    exitCode: Schema.Number,
  }),
]);

export type GhStackOutput = typeof Output.Type;

const run = Effect.fn("spectre.ghStack.gh")(function* (cwd: string, args: ReadonlyArray<string>) {
  const process = yield* Process;
  const ran = yield* Effect.result(
    process.run({
      command: "gh",
      args,
      cwd,
      env: { ...Bun.env, GIT_TERMINAL_PROMPT: "0" },
    }),
  );
  if (ran._tag === "Failure") return { out: "", err: ran.failure.message, code: 127 };
  return { out: ran.success.out.trim(), err: ran.success.err.trim(), code: ran.success.code };
});

const firstLine = (text: string, fallback: string): string =>
  text
    .split("\n")
    .find((line) => line.trim() !== "")
    ?.trim() ?? fallback;

const recordOf = (value: unknown): Record<string, unknown> | undefined =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;

const SAFE_VALUE = /^[A-Za-z0-9][A-Za-z0-9._/#-]*$/;
const URL_VALUE = /^https:\/\/github\.com\/[A-Za-z0-9._/-]+$/;

const validValue = (value: string, allowUrl = false): boolean =>
  !value.startsWith("-") && (SAFE_VALUE.test(value) || (allowUrl && URL_VALUE.test(value)));

const failure = (exitCode: number, err: string): GhStackOutput => ({
  status: "failed",
  problems: firstLine(err, `gh stack exited ${exitCode} with no message`),
  exitCode,
});

const mapExit = (code: number, err: string, action: GhStackInput["action"]): GhStackOutput => {
  if (code === 0) return { status: "ok", action, exitCode: 0 };
  if (code === 2)
    return {
      status: "refused",
      reason: "not-in-stack",
      problems: firstLine(err, "the current branch is not part of a stack"),
    };
  if (code === 3 || code === 7)
    return { status: "conflict", problems: firstLine(err, "a rebase needs conflict resolution") };
  if (code === 5)
    return {
      status: "refused",
      reason: "invalid-target",
      problems: firstLine(err, "gh stack rejected the target"),
    };
  if (code === 6)
    return {
      status: "refused",
      reason: "disambiguation",
      problems: firstLine(err, "gh stack needs a more specific target"),
    };
  if (code === 8)
    return {
      status: "refused",
      reason: "locked",
      problems: firstLine(err, "another gh stack process holds the lock"),
    };
  if (code === 9)
    return {
      status: "unavailable",
      problems: firstLine(err, "stacked pull requests are unavailable on this repository"),
    };
  if (code === 10)
    return {
      status: "refused",
      reason: "modify-recovery",
      problems: firstLine(err, "gh stack modify needs terminal recovery"),
    };
  return failure(code, err);
};

type BranchRow = Schema.Schema.Type<typeof Branch>;

const inspectFailure = (problems: string): GhStackOutput => ({
  status: "failed",
  problems,
  exitCode: 0,
});

const parsePullRow = (value: unknown): BranchRow["pr"] | string => {
  const entry = recordOf(value);
  if (
    entry === undefined ||
    typeof entry.number !== "number" ||
    typeof entry.url !== "string" ||
    typeof entry.state !== "string"
  )
    return "gh stack view --json returned a pull request this tool does not accept";
  return { number: entry.number, url: entry.url, state: entry.state };
};

const parseBranchRow = (one: unknown): BranchRow | string => {
  const row = recordOf(one);
  if (
    row === undefined ||
    typeof row.name !== "string" ||
    typeof row.base !== "string" ||
    typeof row.isCurrent !== "boolean" ||
    typeof row.isMerged !== "boolean" ||
    typeof row.isQueued !== "boolean" ||
    typeof row.needsRebase !== "boolean" ||
    (row.head !== undefined && typeof row.head !== "string")
  )
    return "gh stack view --json returned a branch this tool does not accept";
  const pr = row.pr !== undefined && row.pr !== null ? parsePullRow(row.pr) : undefined;
  if (typeof pr === "string") return pr;
  return {
    name: row.name,
    base: row.base,
    ...(typeof row.head === "string" ? { head: row.head } : {}),
    isCurrent: row.isCurrent,
    isMerged: row.isMerged,
    isQueued: row.isQueued,
    needsRebase: row.needsRebase,
    ...(pr === undefined ? {} : { pr }),
  };
};

const parseInspect = (out: string): GhStackOutput => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(out);
  } catch {
    return inspectFailure("gh stack view --json returned output that is not JSON");
  }
  const body = recordOf(parsed);
  const branches = body?.branches;
  if (
    body === undefined ||
    typeof body.trunk !== "string" ||
    typeof body.currentBranch !== "string" ||
    !Array.isArray(branches)
  )
    return inspectFailure("gh stack view --json returned a shape this tool does not accept");
  const rows: Array<BranchRow> = [];
  for (const one of branches) {
    const row = parseBranchRow(one);
    if (typeof row === "string") return inspectFailure(row);
    rows.push(row);
  }
  return {
    status: "inspected",
    trunk: body.trunk,
    currentBranch: body.currentBranch,
    branches: rows,
  };
};

export const extensionProbe = (cwd: string) =>
  Effect.gen(function* () {
    const process = yield* Process;
    if (!(yield* process.available("gh")))
      return { ok: false as const, problems: "`gh` is not on PATH" };
    const listed = yield* run(cwd, ["extension", "list"]);
    if (listed.code !== 0)
      return { ok: false as const, problems: firstLine(listed.err, "gh extension list failed") };
    const present = listed.out
      .split("\n")
      .some((line) => line.includes("gh-stack") || line.startsWith("gh stack"));
    return present
      ? { ok: true as const }
      : { ok: false as const, problems: "the gh-stack extension is not installed" };
  });

type Args = ReadonlyArray<string> | { refusal: string };

const initArgs = (input: Extract<GhStackInput, { action: "init" }>): Args => {
  if (!validValue(input.branch)) return { refusal: "init branch is not a safe branch name" };
  if (input.base !== undefined && !validValue(input.base))
    return { refusal: "init base is not a safe branch name" };
  return [
    "stack",
    "init",
    ...(input.base === undefined ? [] : ["--base", input.base]),
    input.branch,
  ];
};

const addArgs = (input: Extract<GhStackInput, { action: "add" }>): Args => {
  if (!validValue(input.branch)) return { refusal: "add branch is not a safe branch name" };
  const commit = input.commit;
  return [
    "stack",
    "add",
    ...(commit === undefined ? [] : ["-m", commit.message]),
    ...(commit?.stageAll === true ? ["-A"] : []),
    input.branch,
  ];
};

const navigateArgs = (input: Extract<GhStackInput, { action: "navigate" }>): Args => {
  if (input.to === "switch") {
    if (input.branch === undefined || !validValue(input.branch))
      return { refusal: "navigate switch needs a safe branch name" };
    return ["stack", "switch", input.branch];
  }
  if (input.branch !== undefined)
    return { refusal: "navigate accepts a branch only with to: switch" };
  return ["stack", input.to];
};

const argsFor = (input: GhStackInput): Args => {
  switch (input.action) {
    case "inspect":
      return ["stack", "view", "--json"];
    case "init":
      return initArgs(input);
    case "add":
      return addArgs(input);
    case "checkout":
      if (!validValue(input.target, true))
        return { refusal: "checkout target is not a safe stack number, PR number, URL, or branch" };
      return ["stack", "checkout", input.target];
    case "navigate":
      return navigateArgs(input);
    case "sync":
    case "rebase":
    case "push":
      return ["stack", input.action];
  }
};

const needsCleanTree = (input: GhStackInput): boolean =>
  input.action !== "inspect" && !(input.action === "add" && input.commit !== undefined);

export const executeGhStack = Effect.fn("spectre.ghStack.execute")(function* (
  cwd: string,
  input: GhStackInput,
) {
  const probe = yield* extensionProbe(cwd);
  if (!probe.ok) return { status: "unavailable", problems: probe.problems } satisfies GhStackOutput;

  if (input.action === "inspect") {
    const found = yield* run(cwd, ["stack", "view", "--json"]);
    if (found.code !== 0) return mapExit(found.code, found.err, input.action);
    return parseInspect(found.out);
  }

  const args = argsFor(input);
  if ("refusal" in args)
    return {
      status: "refused",
      reason: "invalid-target",
      problems: args.refusal,
    } satisfies GhStackOutput;

  if (needsCleanTree(input)) {
    const status = yield* run(cwd, ["status", "--porcelain"]);
    if (status.code !== 0)
      return {
        status: "refused",
        reason: "precondition",
        problems: firstLine(status.err, "working tree state could not be read"),
      } satisfies GhStackOutput;
    if (status.out !== "")
      return {
        status: "refused",
        reason: "precondition",
        problems: "working tree is not clean; commit or stash changes before this gh stack action",
      } satisfies GhStackOutput;
  }

  const found = yield* run(cwd, args);
  return mapExit(found.code, found.err, input.action);
});
