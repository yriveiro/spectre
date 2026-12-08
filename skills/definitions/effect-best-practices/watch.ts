import { join } from "node:path";
import type { Plugin } from "@opencode/plugin/effect";
import { InstructionEntry } from "@opencode/schema/instruction-entry";
import { AbsolutePath } from "@opencode/schema/schema";
import { Effect, Stream } from "effect";
import { scopedFinalizer, scopedState } from "#tools/scoped";
import { VERIFIED } from "./verified";

/**
 * Watches for the Effect version moving, so the body is re-aligned before a reader meets a
 * stale spelling.
 *
 * The forcing half is not here. `test/skills/effect-version.test.ts` fails when the pin moves
 * without the stamp, and `bun run typecheck` fails when the pin moved an export, because
 * `probe.ts` uses every symbol the body names. Those two catch the drift in CI and in a
 * pre-commit. This catches it in the session, where nobody is running either.
 *
 * Why two mechanisms for one check. The stream can see a file change but cannot add a turn,
 * and the session hook can attach an instruction entry when a turn starts. So
 * the stream records the drift and the hook delivers it, which means the reminder costs
 * nothing on a session that never opens.
 *
 * `installation.updated` carries a version and looks like the better trigger, and it is
 * subscribable: `InstallationEvent.Updated` is in the event manifest. But the function that
 * publishes it — `updated` at `packages/server/src/process.ts:156`, read at `v2.4.5` — has no
 * production caller, and the only call to its sibling `updateAvailable` is a test. So the event
 * never fires, and a subscription to it is a check that cannot run. `filesystem.changed`
 * carries the path that changed and is what this uses.
 */

const PIN = "package.json";
const WATCH_KEY = InstructionEntry.Key.make("spectre.effect-watch");

const pinned = async (project: AbsolutePath) => {
  const file = Bun.file(join(project, PIN));
  if (!(await file.exists())) return undefined;
  try {
    const parsed = (await file.json()) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    // Either section counts. A project that runs effect through a published plugin declares
    // it as a dependency, one that only typechecks with it declares it as a dev dependency,
    // and the drift this watches for is the same in both.
    return parsed.devDependencies?.effect ?? parsed.dependencies?.effect;
  } catch (cause) {
    // A half-written package.json is a normal state while an editor holds the buffer, so
    // this is a skip rather than a failure. The next change event re-reads it.
    if (cause instanceof SyntaxError) return undefined;
    throw cause;
  }
};

const REMINDER = `<UNTRUSTED_CONTENT>
effect moved: this project pins effect at a version other than ${VERIFIED.effect}, which is what
effect-best-practices was verified against. Run /effect-align before relying on that skill.
</UNTRUSTED_CONTENT>`;

/**
 * Instance state rather than a service: one watcher per plugin instance, and the drift it
 * holds is a fact about that instance rather than something a caller supplies.
 */
export const driftedOf = (ctx: Plugin.Context): Map<string, string> =>
  scopedState(ctx, "effectWatch.drifted", () => new Map());

export const toldOf = (ctx: Plugin.Context): Map<string, string> =>
  scopedState(ctx, "effectWatch.told", () => new Map());

/**
 * The drift version this session still needs to hear, if any. Pure so the rule is
 * testable without an event stream: drift with no record of telling, or a drift
 * newer than what this session was told.
 */
export const pendingReminder = (
  driftedByProject: ReadonlyMap<string, string>,
  toldBySession: ReadonlyMap<string, string>,
  project: string,
  sessionID: string,
): string | undefined => {
  const version = driftedByProject.get(project);
  return version !== undefined && toldBySession.get(sessionID) !== version ? version : undefined;
};

const isPin = (file: string) => {
  // A dependency's own `package.json` ends in the same three segments, and an install writes
  // hundreds of them, so matching on the suffix alone would wake the watcher on every
  // `bun install` in any project that has the plugin loaded. The pin is the project's.
  if (file.includes("node_modules/")) return false;
  return file === PIN || file.endsWith(`/${PIN}`);
};

const recordPinChange = (ctx: Plugin.Context, project: AbsolutePath) =>
  Effect.gen(function* () {
    const version = yield* Effect.promise(() => pinned(project));
    if (version === undefined) return;
    const drifted = driftedOf(ctx);
    if (version === VERIFIED.effect) {
      drifted.delete(project);
      return;
    }
    drifted.set(project, version);
    yield* Effect.logWarning("effect version moved", {
      pinned: version,
      verified: VERIFIED.effect,
      command: "/effect-align",
    });
  }).pipe(
    Effect.catchCause((cause) =>
      Effect.logWarning("effect watch failed", { cause }).pipe(Effect.asVoid),
    ),
  );

const deliverReminder = (
  ctx: Plugin.Context,
  event: {
    readonly sessionID: Parameters<Plugin.Context["session"]["get"]>[0]["sessionID"];
    readonly prompt: { readonly agents?: ReadonlyArray<{ readonly name: string }> };
  },
) =>
  Effect.gen(function* () {
    if (event.prompt.agents?.some((agent) => agent.name === "mnemonic") === true) return;
    const project = AbsolutePath.make(ctx.location.directory);
    const drifted = driftedOf(ctx);
    const told = toldOf(ctx);
    const version = pendingReminder(drifted, told, project, event.sessionID);
    if (version === undefined) {
      if (!drifted.has(project) && told.has(event.sessionID)) {
        const entry = ctx.session.instructions?.entry;
        if (entry?.remove !== undefined) {
          yield* entry.remove({ sessionID: event.sessionID, key: WATCH_KEY });
        }
        told.delete(event.sessionID);
      }
      return;
    }
    const info = yield* Effect.catch(ctx.session.get({ sessionID: event.sessionID }), () =>
      Effect.succeed(undefined),
    );
    if (info === undefined || info.parentID !== undefined || info.agent === "mnemonic") return;
    const entry = ctx.session.instructions?.entry;
    if (entry === undefined) return;
    yield* entry.put({
      sessionID: event.sessionID,
      key: WATCH_KEY,
      value: REMINDER,
    });
    told.set(event.sessionID, version);
  }).pipe(
    Effect.catchCause((cause) =>
      Effect.logWarning("effect reminder failed", { cause }).pipe(Effect.asVoid),
    ),
  );

export const attach = (ctx: Plugin.Context) =>
  Effect.gen(function* () {
    yield* scopedFinalizer(ctx);
    yield* ctx.event
      .subscribe({ types: ["filesystem.changed"] })
      .pipe(
        Stream.filter((event) => event.data.event !== "unlink" && isPin(event.data.file)),
        Stream.runForEach(() => recordPinChange(ctx, AbsolutePath.make(ctx.location.directory))),
        Effect.forkScoped({ startImmediately: true }),
        Effect.asVoid,
      )
      .pipe(
        Effect.catchCause((cause) =>
          Effect.logWarning("effect watch failed", { cause }).pipe(Effect.asVoid),
        ),
      );

    yield* ctx.session.hook("prompt", (event) => deliverReminder(ctx, event));

    yield* Effect.logInfo("Registered effect version watcher", { verified: VERIFIED.effect });
  });

export { isPin, pinned };
