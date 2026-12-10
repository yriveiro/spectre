import { Model as ModelSchema } from "@opencode/plugin/effect";
import { Effect, Option, Schema } from "effect";
import {
  candidates,
  configWatchPaths,
  crosscheckOf,
  DEFAULT_AGENT,
  DEFAULT_PROFILES,
  defaultAgentFor,
  known,
  load,
  priorityOf,
  resolveProfile,
  writePath,
} from "../../tools/definitions/routing/index.ts";
import type { ProfileRouting } from "./usage.ts";

const decodeInfo = Schema.decodeUnknownOption(ModelSchema.Info);

const catalogue = (models: ReadonlyArray<unknown>) =>
  models.flatMap((info) =>
    Option.match(decodeInfo(info), {
      onNone: () => [],
      onSome: (decoded) => [known(decoded)],
    }),
  );

type Spent = {
  readonly ref: string;
  readonly rung?: string | undefined;
};

const spendRef = (one: Spent): string =>
  one.rung === undefined || one.ref.includes("#") ? one.ref : `${one.ref}#${one.rung}`;

export type ProfileCatalog = {
  readonly profiles: ReadonlyArray<ProfileRouting>;
  /** The config paths to watch; a missing one is how a created file is seen. */
  readonly watchPaths: ReadonlyArray<string>;
};

/**
 * A watched-path fingerprint: mtime and size. A missing path carries Bun's
 * sentinel mtime, so creating the file moves the fingerprint. A same-size
 * rewrite inside one millisecond can slip through; that is the tick we accept.
 */
export const configSignature = (paths: ReadonlyArray<string>): string =>
  paths
    .map((path) => {
      const file = Bun.file(path);
      return `${path}\u0000${file.lastModified}\u0000${file.size}`;
    })
    .join("\u0001");

export const watchSignature = (directory: string, paths: ReadonlyArray<string>): string =>
  configSignature(configWatchPaths(directory, paths));

/** The catalogue's model ids, so a swap that keeps the count still invalidates. */
export const catalogueKey = (models: ReadonlyArray<unknown>): string =>
  models
    .map((one) => {
      const model = one as { readonly providerID?: unknown; readonly id?: unknown };
      return `${String(model.providerID ?? "")}/${String(model.id ?? "")}`;
    })
    .join("\u0001");

/**
 * The routing profiles as this project resolves them, each with the agent
 * and the spent `provider/model#rung` the routing tool would use. Read
 * through the same shared module the routing tool spends from
 * (`load`, not `loadProject`, so the global config merges the way the tool
 * merges it), so the panel and the tool cannot disagree about what a
 * profile means.
 *
 * A config the routing tool would refuse — unreadable, or carrying validation
 * problems such as a missing `priority` — returns no profiles: the runs then
 * land in the panel's unrouted rows instead of under refs the tool would
 * never spend. The watch paths come back even then, so the page can watch a
 * broken file and refresh when it is fixed.
 */
export const profileRouting = async (
  directory: string,
  models: ReadonlyArray<unknown>,
): Promise<ProfileCatalog> => {
  const [found, writeTarget] = await Promise.all([
    Effect.runPromise(load(directory)).catch(() => undefined),
    Effect.runPromise(writePath(directory)).catch(() => undefined),
  ]);
  const targets = writeTarget === undefined ? [] : [writeTarget];
  if (found === undefined)
    return { profiles: [], watchPaths: configWatchPaths(directory, targets) };
  const watchPaths = configWatchPaths(directory, [...found.paths, ...targets]);
  const ordered = priorityOf(found.tables.models, found.tables.priority);
  const crosscheck = crosscheckOf(
    found.tables.models,
    found.tables.crosscheck,
    ordered.ranked.map((one) => one.alias),
  );
  const problems = [...found.problems, ...ordered.problems, ...crosscheck.problems];
  if (problems.length > 0) return { profiles: [], watchPaths };
  const kept = candidates(
    ordered.ranked.map((one) => ({ alias: one.alias, ref: one.ref, pinned: undefined })),
    catalogue(models),
  );
  const specs = found.configuredProfiles ? found.tables.profiles : DEFAULT_PROFILES;

  const entries = Object.entries(specs).map(([name, entry]) => ({
    name,
    agent: entry.agent ?? defaultAgentFor(name, DEFAULT_AGENT),
    resolved: resolveProfile(name, entry, kept.kept, DEFAULT_AGENT, crosscheck.listed),
  }));

  const primary: ProfileRouting[] = entries.map(({ name, agent, resolved }) => ({
    name,
    agent,
    ref: resolved.resolution === undefined ? undefined : spendRef(resolved.resolution.primary),
  }));

  const secondary: ProfileRouting[] = entries.flatMap(({ name, agent, resolved }) =>
    resolved.resolution?.crosscheck === undefined
      ? []
      : [
          {
            name,
            agent,
            ref: spendRef(resolved.resolution.crosscheck),
            crosscheck: true,
          },
        ],
  );

  return { profiles: [...primary, ...secondary], watchPaths };
};
