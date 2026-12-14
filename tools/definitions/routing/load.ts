import { dirname, resolve } from "node:path";
import { Effect, Schema } from "effect";
import type { Process } from "#tools/process";
import {
  configPaths,
  fileExists,
  type HostFacts,
  inheritedConfigPath,
  readText,
  shadowedConfig,
} from "./locate";
import { Config, DEFAULT_PROFILES, type File, type ProfileEntry, type Tables } from "./types";

/**
 * Effect renders a decode failure as a sentence plus an `at [...]` chain, which
 * carries the path. Joining the keys turns it into one line naming the key.
 */
const flatten = (message: string): string => {
  const cut = message.lastIndexOf("\n  at [");
  if (cut === -1) return message;
  const path = [...message.slice(cut + 7).matchAll(/"([^"]*)"/g)].map((one) => one[1]);
  return path.length === 0 ? message.slice(0, cut) : `${path.join(".")}: ${message.slice(0, cut)}`;
};

/**
 * The config in a file's text, or the problem with it.
 *
 * The writer asks this question before it replaces a file, so the reader and
 * the writer refuse the same things. One implementation, so a change to the
 * rule is a change in one place.
 */
export const decode = (path: string, text: string): { file?: File; problem?: string } => {
  let raw: unknown;
  try {
    raw = Bun.JSONC.parse(text);
  } catch (e) {
    // `Bun.JSONC.parse` reports the same line and column for every broken
    // document, and ignores anything after the first complete value. So the
    // message is reported and the position is not: the position is wrong.
    return { problem: `${path}: ${(e as Error).message}` };
  }
  try {
    return {
      file: Schema.decodeUnknownSync(Config, { onExcessProperty: "error" })(raw),
    };
  } catch (e) {
    return { problem: `${path}: ${flatten((e as Error).message)}` };
  }
};

const read = Effect.fn("spectre.routing.load.read")(function* (path: string) {
  if (!(yield* fileExists(path))) return undefined;
  return { path, text: yield* readText(path) };
});

const shadowNotice = (shadow: {
  readonly local: string;
  readonly main: string;
  readonly dirty: boolean;
}): string =>
  shadow.dirty
    ? `The uncommitted config file ${shadow.local} differs from the session configuration in ${shadow.main}, so the worktree file is used.`
    : `The committed config file ${shadow.local} differs from the session configuration in ${shadow.main}, so the session configuration is used. Edit ${shadow.local} to make the worktree file win.`;

const one = (entry: ProfileEntry) => ({
  ...entry,
  model: typeof entry.model === "string" ? [entry.model] : entry.model,
});

const settle = <T, R>(
  record: Readonly<Record<string, T | null>> | undefined,
  transform: (value: T) => R,
): Readonly<Record<string, R>> => {
  const out: Record<string, R> = {};
  for (const [key, value] of Object.entries(record ?? {}))
    if (value !== null) out[key] = transform(value);
  return out;
};

/** The tables of a repository with no config. */
const emptyTables = (): Tables => ({
  provider: undefined,
  judge: undefined,
  models: {},
  priority: undefined,
  crosscheck: undefined,
  profiles: {},
});

const empty = (paths: ReadonlyArray<string> = []): Loaded => ({
  tables: emptyTables(),
  sources: [],
  paths,
  problems: [],
  configuredProfiles: false,
  notices: [],
});

export type Loaded = {
  readonly tables: Tables;
  /** The config files that contributed a value, lowest precedence first. */
  readonly sources: ReadonlyArray<string>;
  /** The config files that exist, whether or not they decode. A caller that
   * watches for a change needs the broken one too, or it cannot see the fix. */
  readonly paths: ReadonlyArray<string>;
  readonly problems: ReadonlyArray<string>;
  readonly configuredProfiles: boolean;
  /** The config files routing passed over because another file wins. */
  readonly notices: ReadonlyArray<string>;
};

/**
 * The project's own config, with no global file merged into it.
 *
 * The tool merges, so the session sees the user's defaults on top of the
 * repository's. The page edits the repository's file, and writing the merged
 * result would copy the global config into the repository, which is a change
 * nobody asked for.
 */
export const loadProject = (directory: string): Effect.Effect<Loaded, never, Process> =>
  Effect.gen(function* () {
    const shadow = yield* shadowedConfig(directory);
    const notices = shadow === undefined ? [] : [shadowNotice(shadow)];
    const path = yield* inheritedConfigPath(directory);
    if (path === undefined) return { ...empty(), notices };
    const found = yield* read(path);
    if (found === undefined) return { ...empty(), notices };
    const decoded = decode(found.path, found.text);
    if (decoded.problem !== undefined)
      return { ...empty([found.path]), notices, problems: [decoded.problem] };
    if (decoded.file === undefined) return { ...empty([found.path]), notices };
    const configuredProfiles =
      decoded.file.profiles !== undefined && Object.keys(decoded.file.profiles).length > 0;
    const settledProfiles = settle(decoded.file.profiles, one);
    return {
      tables: {
        provider: decoded.file.provider,
        judge: decoded.file.judge === null ? undefined : decoded.file.judge,
        setup: decoded.file.setup === undefined ? undefined : { from: found.path },
        models: settle(decoded.file.models, (value) => value),
        priority: decoded.file.priority,
        crosscheck: decoded.file.crosscheck,
        profiles: configuredProfiles ? settledProfiles : { ...DEFAULT_PROFILES },
        dictionary:
          decoded.file.dictionary === undefined || decoded.file.dictionary === null
            ? undefined
            : {
                path: resolve(dirname(found.path), decoded.file.dictionary),
                from: found.path,
              },
      },
      sources: [found.path],
      paths: [found.path],
      problems: [],
      configuredProfiles,
      notices,
    };
  });

/** Lowest precedence first. A later entry replaces the earlier one whole. */
export const load = (directory: string, facts?: HostFacts): Effect.Effect<Loaded, never, Process> =>
  Effect.gen(function* () {
    const found = yield* Effect.forEach(yield* configPaths(directory, facts), read);
    const shadow = yield* shadowedConfig(directory, facts);
    const notices = shadow === undefined ? [] : [shadowNotice(shadow)];

    // `null` is kept through the merge, because a removal is a value that
    // overwrites the key it removes. Dropping it first would leave the earlier
    // value standing.
    let models: Record<string, string | null> = {};
    let priority: ReadonlyArray<string> | undefined;
    let crosscheck: ReadonlyArray<string> | undefined;
    let profiles: Record<string, ProfileEntry | null> = {};
    let configuredProfiles = false;
    let provider: string | undefined;
    // A judge is asked for or not asked for. A file that says nothing leaves an
    // earlier file's answer standing, and a file that says `null` removes it,
    // which is how a repository turns a judge off.
    let judge: Tables["judge"];
    let setup: { from: string } | undefined;
    // A string here is the path as written, and the file it was written in, so a
    // relative path resolves against the config that named it rather than against
    // whatever the process happens to be in.
    let dictionary: { path: string; from: string } | undefined;
    const sources: Array<string> = [];
    const paths: Array<string> = [];
    const problems: Array<string> = [];

    for (const source of found) {
      if (source === undefined) continue;
      paths.push(source.path);
      const decoded = decode(source.path, source.text);
      if (decoded.problem !== undefined) {
        problems.push(decoded.problem);
        continue;
      }
      if (decoded.file === undefined) continue;
      sources.push(source.path);
      models = { ...models, ...decoded.file.models };
      // The priority list is a whole value. A later file that states one
      // replaces the earlier order, and a file that says nothing leaves it
      // standing, the same rule `provider` and `judge` follow.
      if (decoded.file.priority !== undefined) priority = [...decoded.file.priority];
      if (decoded.file.crosscheck !== undefined) crosscheck = [...decoded.file.crosscheck];
      profiles = { ...profiles, ...decoded.file.profiles };
      if (decoded.file.profiles !== undefined && Object.keys(decoded.file.profiles).length > 0) {
        configuredProfiles = true;
      }
      if (decoded.file.provider !== undefined) provider = decoded.file.provider;
      if (decoded.file.judge !== undefined)
        judge = decoded.file.judge === null ? undefined : decoded.file.judge;
      // Each file answers the setup question for itself. A later file with no
      // answer clears an earlier one, so a project config over a global decline
      // routes rather than staying silent.
      setup = decoded.file.setup === undefined ? undefined : { from: source.path };

      // `null` removes a path an earlier file set, and `undefined` leaves the
      // earlier one standing. A key the reader did not write must not clear it.
      if (decoded.file.dictionary !== undefined) {
        dictionary =
          decoded.file.dictionary === null
            ? undefined
            : { path: resolve(dirname(source.path), decoded.file.dictionary), from: source.path };
      }
    }

    const settledProfiles = settle(profiles, one);

    return {
      tables: {
        provider,
        judge,
        setup,
        models: settle(models, (value) => value),
        priority,
        crosscheck,
        profiles:
          sources.length > 0 && !configuredProfiles && setup === undefined
            ? { ...DEFAULT_PROFILES }
            : settledProfiles,
        dictionary,
      },
      sources,
      paths,
      problems,
      configuredProfiles,
      notices,
    };
  });
