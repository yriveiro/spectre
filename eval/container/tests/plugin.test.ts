import { afterEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { preparePlugin } from "../plugin";

const temporary: Array<string> = [];

afterEach(async () => {
  for (const path of temporary.splice(0)) await Bun.$`rm -rf ${path}`.nothrow().quiet();
});

const tempDir = async (): Promise<string> => {
  const dir = (await Bun.$`mktemp -d`.text()).trim();
  temporary.push(dir);
  return dir;
};

const absent = async (path: string): Promise<boolean> =>
  (await Bun.$`test -e ${path}`.nothrow().quiet()).exitCode !== 0;

describe("preparePlugin", () => {
  test("copies the publish set from the provided root", async () => {
    const worktree = await tempDir();
    const runDir = await tempDir();
    await Bun.write(join(worktree, "package.json"), JSON.stringify({ files: ["skills"] }));
    await Bun.write(join(worktree, "skills/definitions/foo/index.ts"), "export const foo = 1;\n");
    await Bun.write(join(worktree, "node_modules/.keep"), "");
    await Bun.write(join(worktree, ".git/config"), "gitdir: elsewhere\n");
    await Bun.write(join(worktree, "README.md"), "not published\n");

    const plugin = await preparePlugin(runDir, "mock", worktree);

    expect(await Bun.file(join(plugin, "skills/definitions/foo/index.ts")).text()).toBe(
      "export const foo = 1;\n",
    );
    expect(await Bun.file(join(plugin, "package.json")).exists()).toBe(true);
    expect(await Bun.file(join(plugin, "node_modules/.keep")).exists()).toBe(true);
    expect(await absent(join(plugin, ".git"))).toBe(true);
    expect(await absent(join(plugin, "README.md"))).toBe(true);
  });
});
