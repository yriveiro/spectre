import { describe, expect, test } from "bun:test";
import { HOST_VERSION } from "../scripts/host-version";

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

const rejectStale = (text: string, version: string) =>
  text.includes(`OPENCODE_VERSION ?= ${version}`);

describe("opencode version is in sync across the repo", () => {
  test("the version module reads the manifest pin", async () => {
    expect(HOST_VERSION).toBe(await pinned());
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

  test("scripts/check-docs.ts derives its tag", async () => {
    const text = await read("scripts/check-docs.ts");
    expect(/v\$\{HOST_VERSION\}/.test(text)).toBe(true);
  });

  test(".github/workflows/check.yml clones the pinned branch", async () => {
    const version = await pinned();
    expect((await read(".github/workflows/check.yml")).includes(`--branch v${version}`)).toBe(true);
  });

  test("a stale value is rejected", async () => {
    const version = await pinned();
    expect(rejectStale("OPENCODE_VERSION ?= 0.0.0", version)).toBe(false);
  });
});
