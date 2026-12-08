import { describe, expect, test } from "bun:test";
import { blind, tuned } from "../fixture";
import { selectCorpus } from "../select";

describe("routing corpus selection", () => {
  test("refuses --tuned because the selected slice has zero rows", () => {
    const selection = selectCorpus({
      blindFlag: false,
      tunedFlag: true,
      rows: 0,
      blindRows: blind,
      tunedRows: tuned,
    });
    expect(selection.refusal).toBeDefined();
    expect(selection.refusal).toContain("tuned");
    expect(selection.slice).toBe("tuned");
    expect(selection.rows).toHaveLength(0);
  });

  test("refuses any selection that resolves to zero rows", () => {
    const selection = selectCorpus({
      blindFlag: false,
      tunedFlag: false,
      rows: 0,
      blindRows: [],
      tunedRows: [],
    });
    expect(selection.refusal).toBeDefined();
    expect(selection.rows).toHaveLength(0);
  });

  test("selects the blind slice and a head of the combined corpus", () => {
    const blindSelection = selectCorpus({
      blindFlag: true,
      tunedFlag: false,
      rows: 0,
      blindRows: blind,
      tunedRows: tuned,
    });
    expect(blindSelection.refusal).toBeUndefined();
    expect(blindSelection.slice).toBe("blind");
    expect(blindSelection.rows).toHaveLength(blind.length);

    const headSelection = selectCorpus({
      blindFlag: false,
      tunedFlag: false,
      rows: 7,
      blindRows: blind,
      tunedRows: tuned,
    });
    expect(headSelection.refusal).toBeUndefined();
    expect(headSelection.slice).toBe("all");
    expect(headSelection.rows).toHaveLength(7);
  });
});
