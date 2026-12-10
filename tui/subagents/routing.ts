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
  /** The config paths to watch for a change, including a missing one. */
  readonly paths: ReadonlyArray<string>;
};

/**
 * A fingerprint of the config files the last resolve read. The page keeps the
 * last one and re-resolves when it changes, so an edit or a created file lands
 * without a restart. The mtime and the size move on a rewrite; a missing path
 * carries Bun's sentinel mtime, so creating the file changes it too.
 */
export const configSignature = (paths: ReadonlyArray<string>): string =>
  paths
    .map((path) => {
      const file = Bun.file(path);
      return `${path}\u0000${file.lastModified}\u0000${file.size}`;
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
 * never spend. The paths come back on every branch, so the page can watch a
 * broken file and refresh when it is fixed.
 */
export const profileRouting = async (
  directory: string,
  models: ReadonlyArray<unknown>,
): Promise<ProfileCatalog> => {
  const found = await Effect.runPromise(load(directory)).catch(() => undefined);
  if (found === undefined) return { profiles: [], paths: configWatchPaths(directory, []) };
  const paths = configWatchPaths(directory, found.paths);
  const ordered = priorityOf(found.tables.models, found.tables.priority);
  const crosscheck = crosscheckOf(
    found.tables.models,
    found.tables.crosscheck,
    ordered.ranked.map((one) => one.alias),
  );
  const problems = [...found.problems, ...ordered.problems, ...crosscheck.problems];
  if (problems.length > 0) return { profiles: [], paths };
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

  return { profiles: [...primary, ...secondary], paths };
};
