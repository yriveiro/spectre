import { mkdir, rename, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { Effect } from "effect";
import { type Board, type BoardCounts, type BoardFile, parseBoardFiles } from "./board";
import { type ItemKind, KIND_DIRECTORY } from "./ids";
import type { FleetLayout } from "./layout";

export type ReadResult =
  | { readonly status: "ok"; readonly text: string }
  | { readonly status: "missing" }
  | { readonly status: "failed"; readonly message: string };

export const readText = (path: string): Effect.Effect<ReadResult> =>
  Effect.result(
    Effect.tryPromise({
      try: async () => {
        const file = Bun.file(path);
        if (!(await file.exists())) return undefined;
        return await file.text();
      },
      catch: (cause) => (cause instanceof Error ? cause.message : String(cause)),
    }),
  ).pipe(
    Effect.map((result) => {
      if (result._tag === "Failure") return { status: "failed" as const, message: result.failure };
      return result.success === undefined
        ? { status: "missing" as const }
        : { status: "ok" as const, text: result.success };
    }),
  );

export const exists = (path: string): Effect.Effect<boolean> =>
  Effect.promise(async () => {
    try {
      await Bun.file(path).stat();
      return true;
    } catch {
      return false;
    }
  });

const DEFAULT_STALE_LOCK_MS = 30_000;

const errorCode = (cause: unknown): string | undefined =>
  typeof cause === "object" && cause !== null && "code" in cause && typeof cause.code === "string"
    ? cause.code
    : undefined;

const errorMessage = (cause: unknown): string =>
  cause instanceof Error ? cause.message : String(cause);

export type ListJsoncResult = {
  readonly files: ReadonlyArray<string>;
  readonly problem?: string;
};

export const listJsonc = (directory: string): Effect.Effect<ListJsoncResult> =>
  Effect.promise(async () => {
    const names: string[] = [];
    try {
      for await (const name of new Bun.Glob("*.jsonc").scan({ cwd: directory, onlyFiles: true })) {
        names.push(name);
      }
    } catch (cause) {
      if (errorCode(cause) === "ENOENT") return { files: [] };
      return { files: [], problem: `${directory}: ${errorMessage(cause)}` };
    }
    return { files: names.toSorted() };
  });

export const writeAtomic = (path: string, contents: string): Effect.Effect<void, string> =>
  Effect.tryPromise({
    try: async () => {
      await mkdir(dirname(path), { recursive: true });
      const tmp = `${path}.${Bun.randomUUIDv7()}.tmp`;
      try {
        await Bun.write(tmp, contents);
        await rename(tmp, path);
      } catch (cause) {
        await rm(tmp, { force: true }).catch(() => undefined);
        throw cause;
      }
    },
    catch: (cause) => errorMessage(cause),
  });

export type BoardLockOptions = {
  readonly staleMs?: number;
  readonly owner?: string;
};

const lockTimestamp = async (lockDir: string): Promise<number | undefined> => {
  const ownerFile = Bun.file(join(lockDir, "owner.json"));
  if (await ownerFile.exists()) {
    const parsed = JSON.parse(await ownerFile.text()) as { at?: unknown };
    if (typeof parsed.at === "number" && Number.isFinite(parsed.at)) return parsed.at;
  }
  const dir = Bun.file(lockDir);
  if (!(await dir.exists())) return undefined;
  return (await dir.stat()).mtimeMs;
};

const writeLockOwner = async (lockDir: string, token: string, owner?: string): Promise<void> => {
  const payload = {
    pid: process.pid,
    at: Date.now(),
    token,
    ...(owner === undefined ? {} : { owner }),
  };
  await Bun.write(join(lockDir, "owner.json"), `${JSON.stringify(payload)}\n`);
};

const readLockToken = async (lockDir: string): Promise<string | undefined> => {
  const ownerFile = Bun.file(join(lockDir, "owner.json"));
  if (!(await ownerFile.exists())) return undefined;
  const parsed = JSON.parse(await ownerFile.text()) as { token?: unknown };
  return typeof parsed.token === "string" ? parsed.token : undefined;
};

export const acquireBoardLock = (
  boardRoot: string,
  options?: BoardLockOptions,
): Effect.Effect<string, string> =>
  Effect.tryPromise({
    try: async () => {
      const fleetDir = join(boardRoot, ".spectre", "fleet");
      const lockDir = join(fleetDir, ".lock");
      const staleMs = options?.staleMs ?? DEFAULT_STALE_LOCK_MS;
      const token = Bun.randomUUIDv7();
      await mkdir(fleetDir, { recursive: true });
      try {
        await mkdir(lockDir);
      } catch (cause) {
        if (errorCode(cause) !== "EEXIST") throw cause;
        const at = await lockTimestamp(lockDir);
        if (at === undefined || Date.now() - at < staleMs) throw cause;
        const tombstone = join(fleetDir, `.lock.stale.${token}`);
        await rename(lockDir, tombstone);
        await rm(tombstone, { recursive: true, force: true }).catch(() => undefined);
        await mkdir(lockDir);
      }
      await writeLockOwner(lockDir, token, options?.owner);
      return token;
    },
    catch: (cause) => errorMessage(cause),
  });

export const releaseBoardLock = (boardRoot: string, token?: string): Effect.Effect<void> =>
  Effect.promise(async () => {
    const lockDir = join(boardRoot, ".spectre", "fleet", ".lock");
    if (token !== undefined) {
      const current = await readLockToken(lockDir).catch(() => undefined);
      if (current !== token) return;
    }
    await rm(lockDir, {
      recursive: true,
      force: true,
    }).catch(() => undefined);
  });

export const withBoardLock = <A, E, R>(
  boardRoot: string,
  work: Effect.Effect<A, E, R>,
  options?: BoardLockOptions,
): Effect.Effect<A, E | string, R> =>
  acquireBoardLock(boardRoot, options).pipe(
    Effect.flatMap((token) => Effect.ensuring(work, releaseBoardLock(boardRoot, token))),
  );

export const boardDirectory = (layout: FleetLayout): string =>
  join(layout.boardRoot, ".spectre", "fleet");

export const itemFilePath = (layout: FleetLayout, kind: ItemKind, id: string): string =>
  join(boardDirectory(layout), KIND_DIRECTORY[kind], `${id}.jsonc`);

export const loadBoard = (
  layout: FleetLayout,
  knownSkills: ReadonlySet<string>,
): Effect.Effect<{
  readonly board: Board;
  readonly problems: ReadonlyArray<string>;
  readonly counts: BoardCounts;
}> =>
  Effect.gen(function* () {
    const files: BoardFile[] = [];
    const problems: string[] = [];
    for (const kind of ["initiative", "epic", "task"] as const) {
      const directory = join(boardDirectory(layout), KIND_DIRECTORY[kind]);
      const listed = yield* listJsonc(directory);
      if (listed.problem !== undefined) {
        problems.push(listed.problem);
        continue;
      }
      for (const filename of listed.files) {
        const read = yield* readText(join(directory, filename));
        if (read.status === "missing") {
          problems.push(`${KIND_DIRECTORY[kind]}/${filename}: missing`);
          continue;
        }
        if (read.status === "failed") {
          problems.push(`${KIND_DIRECTORY[kind]}/${filename}: ${read.message}`);
          continue;
        }
        files.push({ kind, filename, text: read.text });
      }
    }
    const parsed = parseBoardFiles(files, knownSkills);
    return {
      board: parsed.board,
      counts: parsed.counts,
      problems: [...new Set([...problems, ...parsed.problems])].toSorted(),
    };
  });
