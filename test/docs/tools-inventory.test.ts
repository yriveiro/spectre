import { describe, expect, test } from "bun:test";

const ROOT = `${import.meta.dir}/../..`;
const PAGE = `${ROOT}/docs/features/tools-system.md`;
const DEFINITIONS = `${ROOT}/tools/definitions`;

const registeredTools = async (): Promise<Array<string>> => {
  const names: Array<string> = [];
  for await (const path of new Bun.Glob("**/*.ts").scan({ cwd: DEFINITIONS })) {
    const source = await Bun.file(`${DEFINITIONS}/${path}`).text();
    for (const match of source.matchAll(/name:\s*"([A-Za-z][A-Za-z0-9]*)",/g)) {
      const [, name] = match;
      if (name === undefined) continue;
      const tail = source.slice(match.index, match.index + 1200);
      if (/namespace:\s*"spectre"/.test(tail)) names.push(name);
    }
  }
  return names.toSorted();
};

const inventoryRows = async (): Promise<Array<string>> => {
  const page = await Bun.file(PAGE).text();
  const section = page.split("### Registered tools")[1]?.split("\n### ")[0] ?? "";
  return [...section.matchAll(/^\| `([^`]+)` \|/gm)]
    .map((match) => match[1])
    .filter((name): name is string => name !== undefined)
    .toSorted();
};

describe("the tool inventory lists every registered tool", () => {
  test("a tool the definitions declare has a row in the table", async () => {
    const declared = await registeredTools();
    const rows = await inventoryRows();

    expect(declared.filter((name) => !rows.includes(name))).toEqual([]);
    expect(rows.filter((name) => !declared.includes(name))).toEqual([]);
    expect(rows.length).toBe(declared.length);
  });
});
