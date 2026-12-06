import { describe, expect, test } from "bun:test";
import { VERIFIED } from "../../skills/definitions/effect-best-practices/verified";

/**
 * `effect-best-practices/SKILL.md` makes claims about one Effect build. This holds that build
 * to the pin, so a version bump cannot leave the body describing an Effect that is no longer
 * installed.
 *
 * The suite fails in two places when the pin moves and nobody re-aligns. Here, because the
 * stamp no longer matches the pin. In `bun run typecheck`, because `probe.ts` uses every
 * symbol the body names and the compiler checks each one. Neither fails on its own: a
 * matching stamp with a moved export passes this file, and a matching export with a stale
 * stamp compiles. Together they cover a bump that renames something and a bump that only
 * moves the number.
 */

const DIR = "skills/definitions/effect-best-practices";
const PIN = "package.json";

const pinned = async () => {
  const text = await Bun.file(PIN).text();
  // `bun.lock` is not consulted: it records what resolved, not what the repo asked for, so
  // it agrees with a pin that has already moved and would hide the bump this is for.
  //
  // The build under test is the dev pin. `effect` is a peer with a range, because that is
  // what a published plugin must declare, and the dev entry is the exact build the typecheck
  // and this suite resolve. Reading `peerDependencies` here would compare a range to a
  // version and pass on a bump that moved only the range.
  return (JSON.parse(text) as { devDependencies: Record<string, string> }).devDependencies["effect"];
};

const installed = async () => {
  const file = Bun.file("node_modules/effect/package.json");
  if (!(await file.exists())) {
    throw new Error("node_modules/effect is absent: run `bun install` before this suite");
  }
  return (await file.json()) as { version: string };
};

describe("effect-best-practices is aligned with the installed Effect", () => {
  test("the stamp is the pinned version", async () => {
    expect(await pinned()).toBe(VERIFIED.effect);
  });

  test("the stamp is the installed version", async () => {
    const { version } = await installed();
    expect(version).toBe(VERIFIED.effect);
  });

  test("the body names the stamped version", async () => {
    // Without this the stamp could drift from the prose and the test would still pass,
    // which is the one thing the reader sees first.
    const body = await Bun.file(`${DIR}/SKILL.md`).text();
    expect(body).toContain(VERIFIED.effect);
  });

  test("the probe is on disk, because a deleted probe is a check that cannot fail", async () => {
    expect(await Bun.file(`${DIR}/probe.ts`).exists()).toBe(true);
  });

  test("the probe is inside the typecheck, or nothing compiles it", async () => {
    // `include` covers `skills`, so the probe compiles without naming it. Assert the rule
    // rather than the path: a `files` entry that drops `skills` takes the probe with it.
    const tsconfig = await Bun.file("tsconfig.json").text();
    expect(tsconfig).toContain('"skills"');
  });
});

/**
 * The OpenCode half of the stamp. Every `@opencode/*` pin, the engine floor, and the
 * installed `@opencode/plugin` are one fact at bump time. A partial bump that moves one
 * dependency and leaves the stamp (or the floor) behind is the rot this catches.
 */
type OpenCodeManifest = {
  readonly dependencies?: Readonly<Record<string, string>>;
  readonly devDependencies?: Readonly<Record<string, string>>;
  readonly engines?: { readonly opencode?: string };
};

const openCodePins = (manifest: OpenCodeManifest): ReadonlyArray<readonly [string, string]> =>
  [...Object.entries(manifest.dependencies ?? {}), ...Object.entries(manifest.devDependencies ?? {})].filter(
    ([name]) => name.startsWith("@opencode/"),
  );

const openCodeFindings = (
  manifest: OpenCodeManifest,
  stamp: string,
  installed: string,
): ReadonlyArray<string> => {
  const findings = openCodePins(manifest)
    .filter(([, version]) => version !== stamp)
    .map(([name, version]) => `${name} is ${version}, stamp is ${stamp}`);
  if (manifest.engines?.opencode !== `>=${stamp}`) {
    findings.push(`engines.opencode is ${manifest.engines?.opencode ?? "absent"}, floor is >=${stamp}`);
  }
  if (installed !== stamp) findings.push(`installed @opencode/plugin is ${installed}, stamp is ${stamp}`);
  return findings;
};

describe("effect-best-practices is aligned with the installed OpenCode", () => {
  test("the real manifest and installed plugin agree with the stamp", async () => {
    const manifest = (await Bun.file(PIN).json()) as OpenCodeManifest;
    const installedPlugin = (await Bun.file("node_modules/@opencode/plugin/package.json").json()) as {
      version: string;
    };
    expect(openCodeFindings(manifest, VERIFIED.opencode, installedPlugin.version)).toEqual([]);
  });

  test("a stale stamp is reported", () => {
    const manifest: OpenCodeManifest = {
      dependencies: { "@opencode/plugin": "2.4.5" },
      engines: { opencode: ">=2.4.5" },
    };
    expect(openCodeFindings(manifest, "2.4.2", "2.4.5")).not.toEqual([]);
  });

  test("one @opencode pin left behind is reported", () => {
    const manifest: OpenCodeManifest = {
      dependencies: { "@opencode/plugin": "2.4.5" },
      devDependencies: { "@opencode/client": "2.4.4" },
      engines: { opencode: ">=2.4.5" },
    };
    expect(openCodeFindings(manifest, "2.4.5", "2.4.5")).toEqual([
      "@opencode/client is 2.4.4, stamp is 2.4.5",
    ]);
  });

  test("an engine floor below the stamp is reported", () => {
    const manifest: OpenCodeManifest = {
      dependencies: { "@opencode/plugin": "2.4.5" },
      engines: { opencode: ">=2.4.4" },
    };
    expect(openCodeFindings(manifest, "2.4.5", "2.4.5")).toEqual([
      "engines.opencode is >=2.4.4, floor is >=2.4.5",
    ]);
  });
});
