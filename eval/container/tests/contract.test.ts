import { afterEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { expectedSkills } from "../../contract";

const temporary: Array<string> = [];

afterEach(async () => {
  for (const path of temporary.splice(0)) await Bun.$`rm -rf ${path}`.nothrow().quiet();
});

const tempDir = async (): Promise<string> => {
  const dir = (await Bun.$`mktemp -d`.text()).trim();
  temporary.push(dir);
  return dir;
};

describe("expectedSkills", () => {
  test("reads only definition folders that carry an index.ts", async () => {
    const worktree = await tempDir();
    await Bun.write(join(worktree, "skills/definitions/foo/index.ts"), "");
    await Bun.write(join(worktree, "skills/definitions/bar/index.ts"), "");
    await Bun.write(join(worktree, "skills/definitions/notes/README.md"), "");

    expect(await expectedSkills(worktree)).toEqual(["bar", "foo"]);
  });
});
