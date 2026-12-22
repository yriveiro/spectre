import { describe, expect, test } from "bun:test";
import { HOST_VERSION } from "#scripts/host-version";

const PIN = "package.json";

const pinned = async (): Promise<string> => {
  const manifest = (await Bun.file(PIN).json()) as {
    dependencies: Record<string, string | undefined>;
  };
  const version = manifest.dependencies["@opencode/plugin"];
  if (version === undefined || version === "")
    throw new Error("package.json: dependencies['@opencode/plugin'] is absent or empty");
  return version;
};

const read = async (path: string) => Bun.file(path).text();

describe("opencode version is in sync across the repo", () => {
  test("every @opencode package and peer floor matches the manifest pin", async () => {
    const version = await pinned();
    const manifest = (await Bun.file(PIN).json()) as {
      engines: { opencode: string };
      dependencies: Record<string, string | undefined>;
      devDependencies: Record<string, string | undefined>;
      peerDependencies: Record<string, string | undefined>;
    };

    expect(manifest.engines.opencode).toBe(`>=${version}`);
    expect(manifest.peerDependencies["@opencode/theme"]).toBe(`>=${version}`);

    for (const [name, declared] of [
      ...Object.entries(manifest.dependencies),
      ...Object.entries(manifest.devDependencies),
    ]) {
      if (!name.startsWith("@opencode/")) continue;
      expect(declared).toBe(version);
      const installed = (await Bun.file(`node_modules/${name}/package.json`).json()) as {
        version: string;
      };
      expect(installed.version).toBe(version);
    }
  });

  test("the version module reads the manifest pin", async () => {
    expect(HOST_VERSION).toBe(await pinned());
  });

  test("skills/catalog.ts names the pinned host version", async () => {
    const [major, minor] = (await pinned()).split(".");
    if (major === undefined || minor === undefined)
      throw new Error(`package.json pin is not a dotted version: ${await pinned()}`);
    const host = `${major}.${minor}`;
    const text = await read("skills/catalog.ts");
    const cited = [...text.matchAll(/OpenCode (\d+\.\d+)/g)].flatMap((match) =>
      match[1] === undefined ? [] : [match[1]],
    );

    expect(cited.length).toBeGreaterThan(0);
    expect(cited.filter((version) => version !== host)).toEqual([]);
  });

  test("Makefile derives the version from package.json", async () => {
    const version = await pinned();
    const text = await read("Makefile");
    expect(text.includes("$(shell sed")).toBe(true);
    const printed = Bun.spawnSync(["make", "-s", "--no-print-directory", "print-opencode-version"]);
    expect(printed.exitCode).toBe(0);
    expect(printed.stdout.toString().trim()).toBe(version);
  });

  test("docker/Dockerfile keeps the one literal the build cannot derive", async () => {
    const version = await pinned();
    expect((await read("docker/Dockerfile")).includes(`ARG OPENCODE_VERSION=${version}`)).toBe(
      true,
    );
  });

  test("eval/container/image.ts derives its tag and build argument", async () => {
    const text = await read("eval/container/image.ts");
    expect(/spectre-eval:\$\{HOST_VERSION\}/.test(text)).toBe(true);
    expect(/--build-arg OPENCODE_VERSION=\$\{HOST_VERSION\}/.test(text)).toBe(true);
  });

  test("scripts/citations.ts derives its tag and check-docs reuses it", async () => {
    const citations = await read("scripts/citations.ts");
    expect(/v\$\{HOST_VERSION\}/.test(citations)).toBe(true);
    const checkDocs = await read("scripts/check-docs.ts");
    expect(checkDocs.includes('from "./citations"')).toBe(true);
    expect(checkDocs.includes("OPENCODE_TAG")).toBe(true);
  });

  test(".github/workflows/check.yml clones the pinned branch", async () => {
    const version = await pinned();
    expect((await read(".github/workflows/check.yml")).includes(`--branch v${version}`)).toBe(true);
  });

  test("@opentui pins stay in lockstep with @opencode/theme and @opentui/solid", async () => {
    const manifest = (await Bun.file(PIN).json()) as {
      devDependencies: Record<string, string | undefined>;
      peerDependencies: Record<string, string | undefined>;
    };
    const core = manifest.devDependencies["@opentui/core"];
    const solid = manifest.devDependencies["@opentui/solid"];
    const themePkg = (await Bun.file("node_modules/@opencode/theme/package.json").json()) as {
      dependencies?: Record<string, string | undefined>;
    };
    const solidPkg = (await Bun.file("node_modules/@opentui/solid/package.json").json()) as {
      dependencies?: Record<string, string | undefined>;
    };

    expect(core).toBeDefined();
    expect(solid).toBe(core);
    expect(manifest.peerDependencies["@opentui/core"]).toBe(`>=${core}`);
    expect(manifest.peerDependencies["@opentui/solid"]).toBe(`>=${core}`);
    expect(themePkg.dependencies?.["@opentui/core"]).toBe(core);
    expect(solidPkg.dependencies?.["@opentui/core"]).toBe(core);
  });
});
