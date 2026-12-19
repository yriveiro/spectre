import { describe, expect, test } from "bun:test";
import { declaredToolNames } from "../tools/declared";

const ROOT = `${import.meta.dir}/../..`;
const PAGE = `${ROOT}/docs/features/tools-system.md`;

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
    const declared = await declaredToolNames();
    const rows = await inventoryRows();

    expect(declared.filter((name) => !rows.includes(name))).toEqual([]);
    expect(rows.filter((name) => !declared.includes(name))).toEqual([]);
    expect(rows.length).toBe(declared.length);
  });
});
