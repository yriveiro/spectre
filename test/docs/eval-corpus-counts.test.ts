import { describe, expect, test } from "bun:test";
import { blind, heldOut, type Row, rows, tuned } from "../../eval/fixture";

const PAGE = `${import.meta.dir}/../../docs/features/eval-harness.md`;

type Counts = readonly [rows: number, judged: number];

const judged = (corpus: ReadonlyArray<Row>): number =>
  corpus.filter((row) => row.provenance !== "neg").length;

const fromFixture = (): ReadonlyMap<string, Counts> =>
  new Map<string, Counts>([
    ["tuned", [tuned.length, judged(tuned)]],
    ["heldOut", [heldOut.length, judged(heldOut)]],
    ["blind", [blind.length, judged(blind)]],
    ["rows", [rows.length, judged(rows)]],
  ]);

const fromPage = async (): Promise<ReadonlyMap<string, Counts>> => {
  const page = await Bun.file(PAGE).text();
  const section = page.split("### Corpora")[1]?.split("\n### ")[0] ?? "";
  const counts = new Map<string, Counts>();
  for (const match of section.matchAll(/^\| skill \| `([^`]+)`[^|]*\| (\d+) \| (\d+) \|/gm)) {
    const [, slice, rowCount, judgedCount] = match;
    if (slice === undefined || rowCount === undefined || judgedCount === undefined) continue;
    counts.set(slice, [Number(rowCount), Number(judgedCount)]);
  }
  return counts;
};

describe("the eval harness page", () => {
  test("states the corpus counts the fixture exports", async () => {
    expect(Object.fromEntries(await fromPage())).toEqual(Object.fromEntries(fromFixture()));
  });
});
