import type { Plugin } from "@opencode/plugin/effect";
import type { ToolHooks } from "@opencode/plugin/effect/tool";
import { InstructionEntry } from "@opencode/schema/instruction-entry";
import type { Session } from "@opencode/schema/session";
import { Effect, type Scope } from "effect";
import type { LoadedSkill } from "./definitions";

export const PRINCIPLES_KEY = InstructionEntry.Key.make("spectre.principles");

const MAX_TRACKED_SESSIONS = 256;

interface SessionTriggers {
  readonly loaded: Set<string>;
  readonly fired: Map<string, string>;
  readonly mutated: Set<string>;
  readonly failedCommands: Map<string, number>;
  announced: string | undefined;
}

interface PromptEvent {
  readonly sessionID: Session.ID;
  readonly prompt?: {
    readonly skills?: ReadonlyArray<{ readonly id?: unknown }>;
  };
}

const createSessionTriggers = (): SessionTriggers => ({
  loaded: new Set(),
  fired: new Map(),
  mutated: new Set(),
  failedCommands: new Map(),
  announced: undefined,
});

const sessionState = (states: Map<string, SessionTriggers>, sessionID: string): SessionTriggers => {
  const existing = states.get(sessionID);
  if (existing !== undefined) {
    states.delete(sessionID);
    states.set(sessionID, existing);
    return existing;
  }
  const created = createSessionTriggers();
  states.set(sessionID, created);
  while (states.size > MAX_TRACKED_SESSIONS) {
    const oldest = states.keys().next().value;
    if (oldest === undefined) break;
    states.delete(oldest);
  }
  return created;
};

const record = (
  state: SessionTriggers,
  leafIds: ReadonlySet<string>,
  id: string,
  reason: string,
): void => {
  if (!leafIds.has(id) || state.loaded.has(id) || state.fired.has(id)) return;
  state.fired.set(id, reason);
};

const DOCUMENT_PATH = /\.(?:md|mdx|markdown)$/i;
const TEST_PATH = /(?:^|\/)(?:__tests__|tests?|spec)\/|(?:^|[/._-])(?:test|spec)s?\.[^/]+$/i;

const VERIFICATION_PATTERNS: ReadonlyArray<RegExp> = [
  /^(?:bun|npm|pnpm|yarn)\s+(?:test|t|run\s+(?:test|typecheck|check|lint|build|format|fmt)|x\s+tsc|tsc)\b/i,
  /^(?:bunx|npx|pnpx)\s+(?:tsc|vitest|jest|biome|eslint|prettier|playwright)\b/i,
  /^(?:tsc|vitest|jest|biome|eslint|prettier|playwright|pytest|mypy|ruff|flake8|black)\b/i,
  /^blood\s+(?:check|test|lint|build)\b/i,
  /^cargo\s+(?:test|check|clippy|build|fmt)\b/i,
  /^go\s+(?:test|build|vet)\b/i,
  /^(?:make|just)\s+(?:test|check|lint|build|typecheck)\b/i,
  /^uv\s+run\s+(?:pytest|ruff|mypy|ty)\b/i,
];

export const isVerificationCommand = (command: string): boolean =>
  command.split(/(?:&&|\|\||[;\n|])/).some((raw) => {
    const segment = raw.trim().replace(/^(?:[A-Za-z_][A-Za-z0-9_]*=\S+\s+)+/, "");
    return segment !== "" && VERIFICATION_PATTERNS.some((pattern) => pattern.test(segment));
  });

const stringField = (input: unknown, key: string): string | undefined => {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  const value = (input as Record<string, unknown>)[key];
  return typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;
};

const toolPath = (input: unknown): string | undefined =>
  stringField(input, "path") ?? stringField(input, "filePath");

const SHELL_EXIT_FAILURE = /\bExit code:\s*[1-9]\d*\b/i;

const resultFailed = (result: unknown): boolean => {
  if (typeof result !== "object" || result === null) return false;
  const recordValue = result as { readonly metadata?: unknown; readonly content?: unknown };
  if (typeof recordValue.metadata === "object" && recordValue.metadata !== null) {
    const metadata = recordValue.metadata as {
      readonly exit?: unknown;
      readonly exitCode?: unknown;
    };
    if (typeof metadata.exit === "number" && metadata.exit !== 0) return true;
    if (typeof metadata.exitCode === "number" && metadata.exitCode !== 0) return true;
  }
  if (!Array.isArray(recordValue.content)) return false;
  return recordValue.content.some(
    (item) =>
      typeof item === "object" &&
      item !== null &&
      (item as { readonly type?: unknown }).type === "text" &&
      typeof (item as { readonly text?: unknown }).text === "string" &&
      SHELL_EXIT_FAILURE.test((item as { readonly text: string }).text),
  );
};

const failing = (event: ToolHooks["execute.after"]): boolean =>
  event.status !== "completed" || resultFailed(event.result);

const normalizeCommand = (command: string): string => command.trim().replace(/\s+/g, " ");

const pendingLeaves = (state: SessionTriggers): ReadonlyArray<readonly [string, string]> =>
  [...state.fired.entries()]
    .filter(([id]) => !state.loaded.has(id))
    .toSorted(([left], [right]) => left.localeCompare(right));

const reminderText = (pending: ReadonlyArray<readonly [string, string]>): string => {
  const items = pending.map(([id, reason]) => `${id} (${reason})`).join(", ");
  return `Spectre skill triggers fired without a skill load: ${items}. Load each matching principle leaf with skill({ id }) or state why it is skipped.`;
};

const syncEntry = (
  ctx: Plugin.Context,
  state: SessionTriggers,
  sessionID: Session.ID,
): Effect.Effect<void> =>
  Effect.gen(function* () {
    const entry = ctx.session?.instructions?.entry;
    if (entry === undefined) return;
    const pending = pendingLeaves(state);
    const value = pending.length === 0 ? undefined : reminderText(pending);
    if (value === state.announced) return;
    if (value === undefined) {
      state.announced = undefined;
      if (typeof entry.remove !== "function") return;
      yield* Effect.ignore(entry.remove({ sessionID, key: PRINCIPLES_KEY }));
      return;
    }
    state.announced = value;
    yield* Effect.ignore(entry.put({ sessionID, key: PRINCIPLES_KEY, value }));
  });

const handleToolAfter = (
  ctx: Plugin.Context,
  states: Map<string, SessionTriggers>,
  leafIds: ReadonlySet<string>,
  event: ToolHooks["execute.after"],
): Effect.Effect<void> =>
  Effect.gen(function* () {
    if (event.agent !== "spectre") return;
    const state = sessionState(states, event.sessionID);

    if (event.tool === "skill") {
      if (event.status !== "completed") return;
      const id = stringField(event.input, "id");
      if (id === undefined || !leafIds.has(id)) return;
      state.loaded.add(id);
      state.fired.delete(id);
      yield* syncEntry(ctx, state, event.sessionID);
      return;
    }

    if (event.tool === "edit" || event.tool === "write") {
      if (event.status !== "completed") return;
      const path = toolPath(event.input);
      if (path === undefined) return;
      state.mutated.add(path);
      if (DOCUMENT_PATH.test(path)) {
        record(state, leafIds, "principle-progressive-disclosure", "documentation edit");
      }
      if (TEST_PATH.test(path)) {
        record(state, leafIds, "principle-test-behavior-not-implementation", "test file edit");
        record(state, leafIds, "principle-evidence", "test file edit");
      }
      if (state.mutated.size >= 3) {
        record(state, leafIds, "principle-hygiene", "multiple files mutated");
        record(state, leafIds, "principle-sequence-verifiable-units", "multiple files mutated");
      }
      yield* syncEntry(ctx, state, event.sessionID);
      return;
    }

    if (event.tool !== "shell") return;
    const command = stringField(event.input, "command");
    if (command === undefined || !isVerificationCommand(command)) return;
    const failed = failing(event);
    record(state, leafIds, "principle-verification", "verification command ran");
    if (failed) {
      record(state, leafIds, "principle-test-for-truth", "verification command failed");
      const key = normalizeCommand(command);
      const failures = (state.failedCommands.get(key) ?? 0) + 1;
      state.failedCommands.set(key, failures);
      if (failures >= 2) {
        record(state, leafIds, "principle-fix-root-causes", "same command failed twice");
      }
    }
    yield* syncEntry(ctx, state, event.sessionID);
  });

const handlePrompt = (
  ctx: Plugin.Context,
  states: Map<string, SessionTriggers>,
  leafIds: ReadonlySet<string>,
  event: PromptEvent,
): Effect.Effect<void> =>
  Effect.gen(function* () {
    const state = states.get(event.sessionID);
    if (state === undefined) return;
    for (const skill of event.prompt?.skills ?? []) {
      if (typeof skill.id === "string" && leafIds.has(skill.id)) state.loaded.add(skill.id);
    }
    state.fired.clear();
    state.mutated.clear();
    state.failedCommands.clear();
    state.announced = undefined;
    const entry = ctx.session?.instructions?.entry;
    if (typeof entry?.remove === "function") {
      yield* Effect.ignore(entry.remove({ sessionID: event.sessionID, key: PRINCIPLES_KEY }));
    }
  });

export const attachSkillTriggerGuard = (
  ctx: Plugin.Context,
  skills: ReadonlyArray<LoadedSkill>,
): Effect.Effect<void, never, Scope.Scope> =>
  Effect.gen(function* () {
    const leafIds = new Set(
      skills
        .filter(
          (skill) =>
            skill.catalog.tier === "push" &&
            skill.catalog.group === "leaf" &&
            skill.id.startsWith("principle-"),
        )
        .map((skill) => skill.id as string),
    );
    if (leafIds.size === 0) return;
    const states = new Map<string, SessionTriggers>();

    if (typeof ctx.tool?.hook === "function") {
      yield* ctx.tool.hook("execute.after", (event) =>
        handleToolAfter(ctx, states, leafIds, event),
      );
    }
    if (typeof ctx.session?.hook === "function") {
      yield* ctx.session.hook("prompt", (event) => handlePrompt(ctx, states, leafIds, event));
    }

    yield* Effect.logInfo("Registered skill trigger guard", { leaves: leafIds.size });
  });
