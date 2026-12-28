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

export const listJsonc = (directory: string): Effect.Effect<ReadonlyArray<string>> =>
  Effect.promise(async () => {
    const names: string[] = [];
    try {
      for await (const name of new Bun.Glob("*.jsonc").scan({ cwd: directory, onlyFiles: true })) {
        names.push(name);
      }
    } catch {
      return [];
    }
    return names.toSorted();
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
    catch: (cause) => (cause instanceof Error ? cause.message : String(cause)),
  });

export const acquireBoardLock = (boardRoot: string): Effect.Effect<void, string> =>
  Effect.tryPromise({
    try: async () => {
      await mkdir(join(boardRoot, ".spectre", "fleet"), { recursive: true });
      await mkdir(join(boardRoot, ".spectre", "fleet", ".lock"));
    },
    catch: (cause) => (cause instanceof Error ? cause.message : String(cause)),
  });

export const releaseBoardLock = (boardRoot: string): Effect.Effect<void> =>
  Effect.promise(async () => {
    await rm(join(boardRoot, ".spectre", "fleet", ".lock"), {
      recursive: true,
      force: true,
    }).catch(() => undefined);
  });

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
      const names = yield* listJsonc(directory);
      for (const filename of names) {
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
