import { join } from "node:path";
import { Effect } from "effect";
import { Process } from "#tools/process";
import { orUndefined } from "#tools/result";

/** The canonical name. The reader writes this and takes it first. */
export const FILE_NAME = "spectre.json";

/**
 * The name the reader wrote before the file was JSON. Still read, so an
 * existing setup keeps working, and its comments are ignored rather than
 * rejected. One directory never contributes both: the canonical file wins and
 * this one is left alone.
 */
export const LEGACY_NAME = "spectre.jsonc";

/**
 * The directory holding the global config, or `undefined` when the environment
 * cannot name one. Never guesses a path it was not given.
 *
 * No plugin context domain names this directory, so the host's precedence is
 * repeated here, read at `v2.5.1`:
 *   - `packages/util/src/global.ts:79` — `OPENCODE_CONFIG_DIR ?? Path.config`
 *   - `packages/util/src/global-roots.ts:7` — `XDG_CONFIG_HOME || home/.config`, and
 *     `roots(app)` joins that with `"opencode"` at line 15
 *
 * #227 tracks the upstream context gap that keeps this precedence here.
 */
export const globalConfigDirFrom = (
  env: Readonly<Record<string, string | undefined>>,
): string | undefined => {
  const value = (name: string): string | undefined => {
    const found = env[name];
    return found === undefined || found === "" ? undefined : found;
  };
  const configured = value("OPENCODE_CONFIG_DIR");
  if (configured !== undefined) return configured;

  const xdg = value("XDG_CONFIG_HOME");
  if (xdg !== undefined) return join(xdg, "opencode");

  const home = value("HOME");
  return home === undefined ? undefined : join(home, ".config", "opencode");
};

const globalConfigDir: Effect.Effect<string | undefined> = Effect.sync(() =>
  globalConfigDirFrom(Bun.env),
);

export const fileExists = Effect.fn("spectre.routing.locate.exists")(function* (path: string) {
  const found = yield* Effect.result(
    Effect.tryPromise({ try: () => Bun.file(path).exists(), catch: (cause) => cause }),
  );
  return found._tag === "Success" ? found.success : false;
});

export const readText = Effect.fn("spectre.routing.locate.readText")(function* (path: string) {
  const found = yield* Effect.result(
    Effect.tryPromise({ try: () => Bun.file(path).text(), catch: (cause) => cause }),
  );
  return found._tag === "Success" ? found.success : "";
});

const oneFile = (directory: string): Effect.Effect<string | undefined> =>
  Effect.gen(function* () {
    const canonical = join(directory, FILE_NAME);
    if (yield* fileExists(canonical)) return canonical;
    const legacy = join(directory, LEGACY_NAME);
    return (yield* fileExists(legacy)) ? legacy : undefined;
  });

const gitOut = Effect.fn("spectre.routing.locate.gitOut")(function* (
  cwd: string,
  args: ReadonlyArray<string>,
) {
  const process = yield* Process;
  const ran = yield* orUndefined(process.run({ command: "git", args, cwd }));
  if (ran === undefined || ran.code !== 0) return undefined;
  return ran.out.trim();
});

const parseWorktreeBlock = (block: string) => {
  let directory: string | undefined;
  let branch: string | undefined;
  let bare = false;
  for (const line of block.split("\n")) {
    if (line.startsWith("worktree ")) directory = line.slice("worktree ".length).trim();
    else if (line === "bare") bare = true;
    else if (line.startsWith("branch refs/heads/"))
      branch = line.slice("branch refs/heads/".length).trim();
  }
  return directory === undefined ? undefined : { directory, branch, bare };
};

const parseMainWorktree = (porcelain: string): string | undefined => {
  const rows = porcelain
    .trim()
    .split("\n\n")
    .flatMap((block) => {
      const parsed = parseWorktreeBlock(block);
      return parsed === undefined ? [] : [parsed];
    });
  return (
    rows.find((one) => one.branch === "main")?.directory ?? rows.find((one) => !one.bare)?.directory
  );
};

const linkedWorktreeMain = Effect.fn("spectre.routing.locate.linkedWorktreeMain")(function* (
  directory: string,
) {
  if (!(yield* fileExists(join(directory, ".git")))) return undefined;
  const [top, porcelain] = yield* Effect.all(
    [
      gitOut(directory, ["rev-parse", "--path-format=absolute", "--show-toplevel"]),
      gitOut(directory, ["worktree", "list", "--porcelain"]),
    ],
    { concurrency: "unbounded" },
  );
  if (top === undefined || porcelain === undefined) return undefined;
  const mainDir = parseMainWorktree(porcelain);
  return mainDir === undefined || mainDir === top ? undefined : mainDir;
});

const hasLocalConfigChanges = Effect.fn("spectre.routing.locate.dirty")(function* (
  directory: string,
) {
  const status = yield* gitOut(directory, ["status", "--porcelain", "--", FILE_NAME, LEGACY_NAME]);
  return status !== undefined && status !== "";
});

export type HostFacts = {
  readonly canonical?: string;
  readonly dirtyConfig?: boolean;
};

const mainWorktree = (
  directory: string,
  facts?: HostFacts,
): Effect.Effect<string | undefined, never, Process> =>
  facts?.canonical === undefined
    ? linkedWorktreeMain(directory)
    : Effect.succeed(facts.canonical === directory ? undefined : facts.canonical);

const dirtyConfig = (
  directory: string,
  facts?: HostFacts,
): Effect.Effect<boolean, never, Process> =>
  facts?.dirtyConfig === undefined
    ? hasLocalConfigChanges(directory)
    : Effect.succeed(facts.dirtyConfig);

const resolveProjectFile = (
  directory: string,
  facts?: HostFacts,
): Effect.Effect<string | undefined, never, Process> =>
  Effect.gen(function* () {
    const mainDir = yield* mainWorktree(directory, facts);
    if (mainDir === undefined) return yield* oneFile(directory);
    const [localFile, mainFile, localDirty] = yield* Effect.all(
      [oneFile(directory), oneFile(mainDir), dirtyConfig(directory, facts)],
      { concurrency: "unbounded" },
    );
    if (localFile !== undefined && localDirty) return localFile;
    return mainFile ?? localFile;
  });

export type ShadowedConfig = {
  readonly local: string;
  readonly main: string;
  readonly dirty: boolean;
};

export const shadowedConfig = (
  directory: string,
  facts?: HostFacts,
): Effect.Effect<ShadowedConfig | undefined, never, Process> =>
  Effect.gen(function* () {
    const mainDir = yield* mainWorktree(directory, facts);
    if (mainDir === undefined) return undefined;
    const [localFile, mainFile, dirty] = yield* Effect.all(
      [oneFile(directory), oneFile(mainDir), dirtyConfig(directory, facts)],
      { concurrency: "unbounded" },
    );
    if (localFile === undefined || mainFile === undefined || localFile === mainFile)
      return undefined;
    const [localText, mainText] = yield* Effect.all([readText(localFile), readText(mainFile)], {
      concurrency: "unbounded",
    });
    if (localText === mainText) return undefined;
    return { local: localFile, main: mainFile, dirty };
  });

export const writePath = (
  directory: string,
  facts?: HostFacts,
): Effect.Effect<string, never, Process> =>
  Effect.gen(function* () {
    const mainDir = yield* mainWorktree(directory, facts);
    if (mainDir === undefined) return join(directory, FILE_NAME);
    if (yield* dirtyConfig(directory, facts)) {
      return join(directory, FILE_NAME);
    }
    return join(mainDir, FILE_NAME);
  });

export const inheritedConfigPath = (
  directory: string,
  facts?: HostFacts,
): Effect.Effect<string | undefined, never, Process> => resolveProjectFile(directory, facts);

export const configPaths = (
  directory: string,
  facts?: HostFacts,
): Effect.Effect<ReadonlyArray<string>, never, Process> =>
  Effect.gen(function* () {
    const global = yield* globalConfigDir;
    const paths: Array<string | undefined> = [
      global === undefined ? undefined : yield* oneFile(global),
      yield* resolveProjectFile(directory, facts),
    ];
    return paths.filter((one): one is string => one !== undefined);
  });

/**
 * The config files to watch: the ones a read touched plus the locations one
 * can appear in. A missing path is intentional: its stat changes when the
 * file arrives.
 */
export const configWatchPaths = (
  directory: string,
  read: ReadonlyArray<string>,
): ReadonlyArray<string> => {
  const global = globalConfigDirFrom(Bun.env);
  const candidates = [
    ...read,
    join(directory, FILE_NAME),
    join(directory, LEGACY_NAME),
    ...(global === undefined ? [] : [join(global, FILE_NAME), join(global, LEGACY_NAME)]),
  ];
  return [...new Set(candidates)];
};
