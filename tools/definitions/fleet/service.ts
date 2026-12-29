import { join, relative, sep } from "node:path";
import type { Plugin, Tool } from "@opencode/plugin/effect";
import { Effect } from "effect";
import { assertPermission } from "#tools/guard";
import { definitions } from "../../../skills/definitions";
import { type Board, type BoardItem, parseItemFile, serializeItem, validateBoard } from "./board";
import type { FleetInput, FleetOutput } from "./contract";
import { computeDashboard } from "./dashboard";
import { type ItemId, type ItemKind, parseItemId } from "./ids";
import { type FleetLayout, resolveLayout } from "./layout";
import { type Profile, parseProfile, ROLE_IDS, type RoleId } from "./profile";
import { effectiveQualityOf, type ReadinessRow, readinessRows } from "./readiness";
import { driftAgents, loadTemplates, type RenderedAgent, renderAgents } from "./render";
import {
  acquireBoardLock,
  boardDirectory,
  exists,
  itemFilePath,
  loadBoard,
  readText,
  releaseBoardLock,
  writeAtomic,
} from "./store";

const knownSkills = new Set(definitions.map((definition) => definition.id));

const jsonc = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;

type ProfileResult = {
  readonly status: "valid" | "invalid";
  readonly path: string;
  readonly problems: ReadonlyArray<string>;
  readonly profile?: Profile;
};

const checkProfile = (layout: FleetLayout): Effect.Effect<ProfileResult> =>
  Effect.gen(function* () {
    const path = layout.profilePath;
    const read = yield* readText(path);
    if (read.status === "missing") {
      return { status: "invalid", path, problems: [`${path}: missing profile`] };
    }
    if (read.status === "failed") {
      return { status: "invalid", path, problems: [`${path}: ${read.message}`] };
    }
    let raw: unknown;
    try {
      raw = Bun.JSONC.parse(read.text);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      return { status: "invalid", path, problems: [`${path}: malformed JSONC: ${message}`] };
    }
    const parsed = parseProfile(raw, knownSkills);
    if (parsed.profile === undefined) {
      return { status: "invalid", path, problems: parsed.problems };
    }
    const missing: string[] = [];
    for (const [index, relative] of parsed.profile.project.paths.entries()) {
      if (!(yield* exists(join(layout.worktreeRoot, relative)))) {
        missing.push(`${path}: project.paths[${index}]: missing path ${relative}`);
      }
    }
    for (const role of ROLE_IDS) {
      for (const [index, source] of parsed.profile.roles[role].sources.entries()) {
        if (!(yield* exists(join(layout.worktreeRoot, source.path)))) {
          missing.push(
            `${path}: roles.${role}.sources[${index}].path: missing path ${source.path}`,
          );
        }
      }
    }
    if (missing.length > 0) {
      return { status: "invalid", path, problems: missing, profile: parsed.profile };
    }
    return { status: "valid", path, problems: [], profile: parsed.profile };
  });

type AgentView = {
  readonly status: "clean" | "drift";
  readonly files: ReadonlyArray<{
    readonly role: string;
    readonly path: string;
    readonly state: "current" | "stale" | "missing" | "unowned";
  }>;
  readonly problems: ReadonlyArray<string>;
  readonly rendered: ReadonlyArray<RenderedAgent>;
  readonly existing: Partial<Record<RoleId, string>>;
  readonly templates: Record<RoleId, string>;
};

const loadTemplateSet = (): Effect.Effect<Record<RoleId, string>, string> =>
  Effect.tryPromise({
    try: () => loadTemplates(),
    catch: (cause) => (cause instanceof Error ? cause.message : String(cause)),
  });

const inspectAgents = (
  layout: FleetLayout,
  profile: Profile,
): Effect.Effect<AgentView | { readonly failed: string }> =>
  Effect.gen(function* () {
    const templates = yield* Effect.result(loadTemplateSet());
    if (templates._tag === "Failure") return { failed: `templates: ${templates.failure}` };
    const rendered = yield* Effect.result(
      Effect.try({
        try: () => renderAgents(profile, templates.success),
        catch: (cause) => (cause instanceof Error ? cause.message : String(cause)),
      }),
    );
    if (rendered._tag === "Failure") return { failed: rendered.failure };
    const existing: Partial<Record<RoleId, string>> = {};
    const readProblems: string[] = [];
    for (const file of rendered.success) {
      const read = yield* readText(join(layout.agentsDir, `${file.role}.md`));
      if (read.status === "ok") existing[file.role] = read.text;
      else if (read.status === "failed") readProblems.push(`${file.path}: ${read.message}`);
    }
    const drift = driftAgents(profile, templates.success, existing);
    const problems = [
      ...readProblems,
      ...drift.filter((row) => row.state !== "current").map((row) => `${row.path}: ${row.state}`),
    ].toSorted();
    return {
      status: problems.length === 0 ? "clean" : "drift",
      files: drift.map((row) => ({ role: row.role, path: row.path, state: row.state })),
      problems,
      rendered: rendered.success,
      existing,
      templates: templates.success,
    };
  });

const findItem = (board: Board, id: ItemId): BoardItem | undefined =>
  board.initiatives.find((item) => item.id === id) ??
  board.epics.find((item) => item.id === id) ??
  board.tasks.find((item) => item.id === id);

const rowOf = (row: ReadinessRow) => ({
  id: row.id,
  kind: row.kind,
  state: row.state,
  ready: row.ready,
  reasons: [...row.reasons],
});

const validateAction = (
  layout: FleetLayout,
  input: Extract<FleetInput, { action: "validate" }>,
): Effect.Effect<FleetOutput> =>
  Effect.gen(function* () {
    const target = input.target ?? "all";
    const wantsProfile = target === "all" || target === "profile";
    const wantsBoard = target === "all" || target === "board";
    const wantsAgents = target === "all" || target === "agents";

    let profileSection: {
      status: "valid" | "invalid" | "skipped";
      path: string;
      problems: string[];
    } = {
      status: "skipped",
      path: layout.profilePath,
      problems: [],
    };
    let boardSection: {
      status: "valid" | "invalid" | "skipped";
      path: string;
      problems: string[];
    } = {
      status: "skipped",
      path: boardDirectory(layout),
      problems: [],
    };
    let agentsSection: {
      status: "clean" | "drift" | "skipped";
      files: ReadonlyArray<{
        role: string;
        path: string;
        state: "current" | "stale" | "missing" | "unowned";
      }>;
      problems: string[];
    } = { status: "skipped", files: [], problems: [] };
    let counts = { initiatives: 0, epics: 0, tasks: 0 };

    let profileResult: ProfileResult | undefined;
    if (wantsProfile || wantsAgents) profileResult = yield* checkProfile(layout);
    if (wantsProfile && profileResult !== undefined) {
      profileSection = {
        status: profileResult.status,
        path: profileResult.path,
        problems: [...profileResult.problems],
      };
    }
    if (wantsBoard) {
      const loaded = yield* loadBoard(layout, knownSkills);
      counts = loaded.counts;
      boardSection = {
        status: loaded.problems.length === 0 ? "valid" : "invalid",
        path: boardDirectory(layout),
        problems: [...loaded.problems],
      };
    }
    if (wantsAgents && profileResult?.status === "valid" && profileResult.profile !== undefined) {
      const view = yield* inspectAgents(layout, profileResult.profile);
      if ("failed" in view) {
        agentsSection = { status: "drift", files: [], problems: [view.failed] };
      } else {
        agentsSection = { status: view.status, files: view.files, problems: [...view.problems] };
      }
    }
    const sectionsOk =
      (!wantsProfile || profileSection.status === "valid") &&
      (!wantsBoard || boardSection.status === "valid") &&
      (!wantsAgents || agentsSection.status === "clean");
    const problems = [
      ...profileSection.problems,
      ...boardSection.problems,
      ...agentsSection.problems,
    ];
    return {
      action: "validate",
      status: sectionsOk ? "valid" : "invalid",
      target,
      layout: {
        worktreeRoot: layout.worktreeRoot,
        boardRoot: layout.boardRoot,
        profilePath: layout.profilePath,
        agentsDir: layout.agentsDir,
        backend: layout.backend,
      },
      counts,
      profile: profileSection,
      board: boardSection,
      agents: {
        status: agentsSection.status,
        files: agentsSection.files.map((file) => ({ ...file })),
        problems: [...agentsSection.problems],
      },
      problems,
    };
  });

const qualityAction = (
  layout: FleetLayout,
  input: Extract<FleetInput, { action: "quality" }>,
): Effect.Effect<FleetOutput> =>
  Effect.gen(function* () {
    const parsed = parseItemId(input.item);
    const loaded = yield* loadBoard(layout, knownSkills);
    if (!parsed.ok) {
      return {
        action: "quality",
        status: "missing",
        item: input.item,
        contributions: [],
        effective: [],
        problems: [...loaded.problems, parsed.problem],
      };
    }
    const item = findItem(loaded.board, parsed.value);
    if (item === undefined) {
      return {
        action: "quality",
        status: "missing",
        item: input.item,
        contributions: [],
        effective: [],
        problems: [...loaded.problems],
      };
    }
    const quality = effectiveQualityOf(loaded.board, item, knownSkills);
    const problems = [...new Set([...loaded.problems, ...quality.problems])].toSorted();
    return {
      action: "quality",
      status: problems.length === 0 ? "ok" : "invalid",
      item: input.item,
      contributions: quality.contributions.map((source) => ({
        level: source.level,
        item: source.item,
        entries: source.entries.map((entry) => ({ ...entry })),
      })),
      effective: quality.effective.map((row) => ({
        skill: row.skill,
        reasons: row.reasons.map((reason) => ({ ...reason })),
      })),
      problems,
    };
  });

const readinessAction = (
  layout: FleetLayout,
  input: Extract<FleetInput, { action: "readiness" }>,
): Effect.Effect<FleetOutput> =>
  Effect.gen(function* () {
    const loaded = yield* loadBoard(layout, knownSkills);
    if (input.item !== undefined) {
      const parsed = parseItemId(input.item);
      if (!parsed.ok) {
        return {
          action: "readiness",
          status: "missing",
          item: input.item,
          rows: [],
          problems: [parsed.problem],
        };
      }
      const row = readinessRows(loaded.board, knownSkills).find((one) => one.id === parsed.value);
      if (row === undefined) {
        return {
          action: "readiness",
          status: "missing",
          item: input.item,
          rows: [],
          problems: [...loaded.problems],
        };
      }
      return {
        action: "readiness",
        status: "ok",
        item: input.item,
        rows: [rowOf(row)],
        problems: [...loaded.problems],
      };
    }
    return {
      action: "readiness",
      status: "ok",
      rows: readinessRows(loaded.board, knownSkills).map(rowOf),
      problems: [...loaded.problems],
    };
  });

const queryAction = (
  layout: FleetLayout,
  input: Extract<FleetInput, { action: "query" }>,
): Effect.Effect<FleetOutput> =>
  Effect.gen(function* () {
    const loaded = yield* loadBoard(layout, knownSkills);
    const readiness = new Map(readinessRows(loaded.board, knownSkills).map((row) => [row.id, row]));
    const all: ReadonlyArray<BoardItem> = [
      ...loaded.board.initiatives,
      ...loaded.board.epics,
      ...loaded.board.tasks,
    ];
    const rows = all
      .filter((item) => {
        const readinessRow = readiness.get(item.id);
        const parent =
          item.kind === "epic" ? item.initiative : item.kind === "task" ? item.epic : undefined;
        if (input.kind !== undefined && item.kind !== input.kind) return false;
        if (input.state !== undefined && item.state !== input.state) return false;
        if (input.parent !== undefined && parent !== input.parent) return false;
        if (input.dependsOn !== undefined && !item.dependsOn.includes(input.dependsOn as never))
          return false;
        if (input.ready !== undefined && readinessRow?.ready !== input.ready) return false;
        return true;
      })
      .map((item) => {
        const readinessRow = readiness.get(item.id);
        const quality = effectiveQualityOf(loaded.board, item, knownSkills);
        const parent =
          item.kind === "epic" ? item.initiative : item.kind === "task" ? item.epic : undefined;
        return {
          id: item.id,
          kind: item.kind,
          title: item.title,
          state: item.state,
          ...(parent === undefined ? {} : { parent }),
          ready: readinessRow?.ready ?? false,
          dependsOn: [...item.dependsOn],
          skills: quality.effective.map((row) => row.skill),
        };
      })
      .toSorted((left, right) => {
        const order = { initiative: 0, epic: 1, task: 2 } as const;
        return order[left.kind] - order[right.kind] || left.id.localeCompare(right.id);
      });
    const total = rows.length;
    const limit = input.limit === undefined ? 200 : Math.max(0, Math.floor(input.limit));
    return {
      action: "query",
      status: "ok",
      total,
      rows: rows.slice(0, limit),
      problems: [...loaded.problems],
    };
  });

const samePath = (left: string, right: string): boolean => left === right;

const canonicalProblem = (layout: FleetLayout): string | undefined =>
  samePath(layout.worktreeRoot, layout.boardRoot)
    ? undefined
    : "board mutations must run in the canonical main checkout";

const addAction = (
  ctx: Pick<Plugin.Context, "permission">,
  layout: FleetLayout,
  toolContext: Tool.Context,
  input: Extract<FleetInput, { action: "add" }>,
): Effect.Effect<FleetOutput, Tool.Error> =>
  Effect.gen(function* () {
    const canonical = canonicalProblem(layout);
    if (canonical !== undefined) {
      return { action: "add", status: "rejected", problems: [canonical] };
    }
    if (Object.hasOwn(input, "state")) {
      return {
        action: "add",
        status: "rejected",
        id: input.id,
        problems: ["add does not accept state; new items are always open"],
      };
    }
    const parsedId = parseItemId(input.id);
    if (!parsedId.ok || parsedId.kind !== input.kind) {
      return {
        action: "add",
        status: "rejected",
        id: input.id,
        problems: [parsedId.ok ? `id must match kind ${input.kind}` : parsedId.problem],
      };
    }
    const raw: Record<string, unknown> = {
      id: input.id,
      title: input.title,
      outcome: input.outcome,
      acceptanceCriteria: input.acceptanceCriteria,
      dependsOn: input.dependsOn ?? [],
      state: "open",
      scope: input.scope,
      deliverable: input.deliverable,
      quality: input.quality,
    };
    if (input.kind === "epic") raw.initiative = input.initiative;
    if (input.kind === "task") raw.epic = input.epic;
    const kind: ItemKind = input.kind;
    const filename = `${input.id}.jsonc`;
    const parsed = parseItemFile(kind, filename, jsonc(raw), knownSkills);
    if (parsed.item === undefined || parsed.problems.length > 0) {
      return {
        action: "add",
        status: "rejected",
        id: input.id,
        problems: [...parsed.problems],
      };
    }
    const file = itemFilePath(layout, kind, input.id);
    if (yield* exists(file)) {
      return {
        action: "add",
        status: "rejected",
        id: input.id,
        problems: [`${input.id}: already exists`],
      };
    }
    const loaded = yield* loadBoard(layout, knownSkills);
    if (loaded.problems.length > 0) {
      return {
        action: "add",
        status: "rejected",
        id: input.id,
        problems: [`board invalid: ${loaded.problems.join("; ")}`],
      };
    }
    const nextBoard: Board =
      parsed.item.kind === "initiative"
        ? { ...loaded.board, initiatives: [...loaded.board.initiatives, parsed.item] }
        : parsed.item.kind === "epic"
          ? { ...loaded.board, epics: [...loaded.board.epics, parsed.item] }
          : { ...loaded.board, tasks: [...loaded.board.tasks, parsed.item] };
    const boardProblems = validateBoard(nextBoard, knownSkills);
    if (boardProblems.length > 0) {
      return { action: "add", status: "rejected", id: input.id, problems: boardProblems };
    }
    const relativePath = relative(layout.worktreeRoot, file).split(sep).join("/");
    yield* assertPermission(ctx, toolContext, "fleet", [relativePath]);
    const lock = yield* Effect.result(acquireBoardLock(layout.boardRoot));
    if (lock._tag === "Failure") {
      return {
        action: "add",
        status: "rejected",
        id: input.id,
        problems: [`board locked: ${lock.failure}`],
      };
    }
    const written = yield* Effect.result(
      Effect.ensuring(
        writeAtomic(file, serializeItem(parsed.item)),
        releaseBoardLock(layout.boardRoot),
      ),
    );
    if (written._tag === "Failure") {
      return { action: "add", status: "failed", id: input.id, problems: [written.failure] };
    }
    return { action: "add", status: "added", id: input.id, path: relativePath, problems: [] };
  });

const EDIT_KEYS = new Set([
  "title",
  "outcome",
  "acceptanceCriteria",
  "dependsOn",
  "scope",
  "deliverable",
  "quality",
]);

const editAction = (
  ctx: Pick<Plugin.Context, "permission">,
  layout: FleetLayout,
  toolContext: Tool.Context,
  input: Extract<FleetInput, { action: "edit" }>,
): Effect.Effect<FleetOutput, Tool.Error> =>
  Effect.gen(function* () {
    const canonical = canonicalProblem(layout);
    if (canonical !== undefined) {
      return { action: "edit", status: "rejected", id: input.id, problems: [canonical] };
    }
    const patch = input.patch as unknown as Record<string, unknown>;
    const keys = Object.keys(patch);
    const unknown = keys.filter((key) => !EDIT_KEYS.has(key));
    if (unknown.length > 0) {
      return {
        action: "edit",
        status: "rejected",
        id: input.id,
        problems: [`patch: unsupported keys ${unknown.join(", ")}`],
      };
    }
    if (keys.length === 0) {
      return {
        action: "edit",
        status: "rejected",
        id: input.id,
        problems: ["patch: must name a field"],
      };
    }
    const parsedId = parseItemId(input.id);
    if (!parsedId.ok) {
      return { action: "edit", status: "missing", id: input.id, problems: [parsedId.problem] };
    }
    const loaded = yield* loadBoard(layout, knownSkills);
    const item = findItem(loaded.board, parsedId.value);
    if (item === undefined) {
      return { action: "edit", status: "missing", id: input.id, problems: [...loaded.problems] };
    }
    const raw = JSON.parse(serializeItem(item)) as Record<string, unknown>;
    for (const key of keys) {
      if (patch[key] !== undefined) raw[key] = patch[key];
    }
    const filename = `${item.id}.jsonc`;
    const parsed = parseItemFile(item.kind, filename, jsonc(raw), knownSkills);
    if (parsed.item === undefined || parsed.problems.length > 0) {
      return { action: "edit", status: "rejected", id: input.id, problems: [...parsed.problems] };
    }
    const nextBoard: Board =
      parsed.item.kind === "initiative"
        ? {
            ...loaded.board,
            initiatives: loaded.board.initiatives.map((one) =>
              one.id === item.id ? (parsed.item as never) : one,
            ),
          }
        : parsed.item.kind === "epic"
          ? {
              ...loaded.board,
              epics: loaded.board.epics.map((one) =>
                one.id === item.id ? (parsed.item as never) : one,
              ),
            }
          : {
              ...loaded.board,
              tasks: loaded.board.tasks.map((one) =>
                one.id === item.id ? (parsed.item as never) : one,
              ),
            };
    const boardProblems = validateBoard(nextBoard, knownSkills);
    if (boardProblems.length > 0) {
      return { action: "edit", status: "rejected", id: input.id, problems: boardProblems };
    }
    const file = itemFilePath(layout, parsed.item.kind, parsed.item.id);
    const relativePath = relative(layout.worktreeRoot, file).split(sep).join("/");
    yield* assertPermission(ctx, toolContext, "fleet", [relativePath]);
    const lock = yield* Effect.result(acquireBoardLock(layout.boardRoot));
    if (lock._tag === "Failure") {
      return {
        action: "edit",
        status: "rejected",
        id: input.id,
        problems: [`board locked: ${lock.failure}`],
      };
    }
    const written = yield* Effect.result(
      Effect.ensuring(
        writeAtomic(file, serializeItem(parsed.item)),
        releaseBoardLock(layout.boardRoot),
      ),
    );
    if (written._tag === "Failure") {
      return { action: "edit", status: "failed", id: input.id, problems: [written.failure] };
    }
    return { action: "edit", status: "updated", id: input.id, path: relativePath, problems: [] };
  });

const dashboardAction = (layout: FleetLayout): Effect.Effect<FleetOutput> =>
  Effect.gen(function* () {
    const loaded = yield* loadBoard(layout, knownSkills);
    const data = computeDashboard(loaded.board, knownSkills);
    return {
      action: "dashboard",
      status: loaded.problems.length === 0 ? "ok" : "degraded",
      totals: { ...data.totals },
      initiatives: data.initiatives.map((row) => ({
        ...row,
        ready: [...row.ready],
        blocked: row.blocked.map((task) => ({ id: task.id, reasons: [...task.reasons] })),
      })),
      ready: data.ready.map(rowOf),
      problems: [...loaded.problems],
    };
  });

const renderAction = (
  ctx: Pick<Plugin.Context, "permission">,
  layout: FleetLayout,
  toolContext: Tool.Context,
): Effect.Effect<FleetOutput, Tool.Error> =>
  Effect.gen(function* () {
    const profileResult = yield* checkProfile(layout);
    if (profileResult.status !== "valid" || profileResult.profile === undefined) {
      return {
        action: "render",
        status: "rejected",
        files: [],
        problems: [...profileResult.problems],
      };
    }
    const view = yield* inspectAgents(layout, profileResult.profile);
    if ("failed" in view) {
      return { action: "render", status: "rejected", files: [], problems: [view.failed] };
    }
    const unowned = view.files.filter((file) => file.state === "unowned");
    if (unowned.length > 0) {
      return {
        action: "render",
        status: "rejected",
        files: [],
        problems: unowned.map((file) => `${file.path}: unowned file`),
      };
    }
    const files = view.rendered.map((rendered) => ({
      role: rendered.role,
      path: rendered.path,
      changed: view.existing[rendered.role] !== rendered.content,
    }));
    const changed = files.filter((file) => file.changed);
    if (changed.length === 0) {
      return { action: "render", status: "unchanged", files, problems: [] };
    }
    yield* assertPermission(
      ctx,
      toolContext,
      "fleet",
      files.map((file) => file.path),
    );
    const failures: string[] = [];
    for (const file of changed) {
      const rendered = view.rendered.find((one) => one.role === file.role);
      if (rendered === undefined) continue;
      const result = yield* Effect.result(
        writeAtomic(join(layout.agentsDir, `${rendered.role}.md`), rendered.content),
      );
      if (result._tag === "Failure") failures.push(`${file.path}: ${result.failure}`);
    }
    if (failures.length > 0) {
      return { action: "render", status: "failed", files, problems: failures };
    }
    return { action: "render", status: "written", files, problems: [] };
  });

export const executeFleet = (
  ctx: Pick<Plugin.Context, "permission" | "location" | "session">,
  input: FleetInput,
  toolContext: Tool.Context,
): Effect.Effect<{ readonly output: FleetOutput }, Tool.Error> =>
  Effect.gen(function* () {
    const layout = yield* resolveLayout(ctx, toolContext.sessionID);
    switch (input.action) {
      case "validate":
        return { output: yield* validateAction(layout, input) };
      case "quality":
        return { output: yield* qualityAction(layout, input) };
      case "readiness":
        return { output: yield* readinessAction(layout, input) };
      case "query":
        return { output: yield* queryAction(layout, input) };
      case "add":
        return { output: yield* addAction(ctx, layout, toolContext, input) };
      case "edit":
        return { output: yield* editAction(ctx, layout, toolContext, input) };
      case "dashboard":
        return { output: yield* dashboardAction(layout) };
      case "render":
        return { output: yield* renderAction(ctx, layout, toolContext) };
    }
  });
