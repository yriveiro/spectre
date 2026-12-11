/**
 * Which ripwire binary to call, and whether it is worth calling.
 *
 * `SPECTRE_RIPWIRE` wins over `Bun.which("ripwire")`, so a test or a pinned
 * install can hand the plugin its binary without touching PATH.
 */

import type { Plugin } from "@opencode/plugin/effect";
import { Duration, Effect } from "effect";
import { Process } from "#tools/process";
import { scopedState } from "#tools/scoped";
import { binaryOf } from "./binary";
import type { Health } from "./policy";

const MIN_VERSION = "0.7.1";
const TIMEOUT_MS = 2_000;

const cacheOf = (ctx: Plugin.Context): Map<string, Health> =>
  scopedState(ctx, "search.probe", () => new Map());

const versionOf = Effect.fn("spectre.search.probe.version")(function* (binary: string) {
  const process = yield* Process;
  const raced = yield* Effect.result(
    process.run({ command: binary, args: ["--version"], cwd: "." }).pipe(
      Effect.timeoutOrElse({
        duration: Duration.millis(TIMEOUT_MS),
        orElse: () => Effect.succeed(undefined),
      }),
    ),
  );
  if (raced._tag === "Failure")
    return { kind: "absent" as const, why: `${binary} --version could not be started` };
  if (raced.success === undefined)
    return { kind: "absent" as const, why: `${binary} --version timed out after ${TIMEOUT_MS} ms` };
  const { out, err, code } = raced.success;
  if (code !== 0) {
    const note = err.trim().slice(0, 200);
    return {
      kind: "absent" as const,
      why:
        note === ""
          ? `${binary} --version exited ${code}`
          : `${binary} --version exited ${code}: ${note}`,
    };
  }
  const match = /ripwire\s+(\d+\.\d+\.\d+)/.exec(out);
  if (match?.[1] === undefined)
    return { kind: "absent" as const, why: `${binary} --version did not print a version` };
  const version = match[1];
  if (Bun.semver.order(version, MIN_VERSION) >= 0)
    return { kind: "ready" as const, binary, version };
  return { kind: "stale" as const, binary, version };
});

export const probeWith = (ctx: Plugin.Context): Effect.Effect<Health, never, Process> =>
  Effect.gen(function* () {
    const binary = binaryOf();
    if (binary === null)
      return {
        kind: "absent" as const,
        why: "ripwire is not on PATH and SPECTRE_RIPWIRE is unset",
      };
    const cache = cacheOf(ctx);
    const hit = cache.get(binary);
    if (hit !== undefined) return hit;
    const health = yield* versionOf(binary);
    if (health.kind === "ready") cache.set(binary, health);
    return health;
  });

export const probe = (ctx: Plugin.Context): Effect.Effect<Health, never, Process> => probeWith(ctx);
