import { head } from "../guard";
import type { Row } from "./fixture";

export type Slice = "blind" | "tuned" | "all";

export type CorpusSelection = {
  readonly slice: Slice;
  readonly rows: ReadonlyArray<Row>;
  readonly refusal?: string;
};

export const selectCorpus = (input: {
  readonly blindFlag: boolean;
  readonly tunedFlag: boolean;
  readonly rows: number;
  readonly blindRows: ReadonlyArray<Row>;
  readonly tunedRows: ReadonlyArray<Row>;
}): CorpusSelection => {
  const slice: Slice = input.blindFlag ? "blind" : input.tunedFlag ? "tuned" : "all";
  const all = [...input.tunedRows, ...input.blindRows];
  const rows =
    slice === "blind"
      ? input.blindRows
      : slice === "tuned"
        ? input.tunedRows
        : input.rows === 0
          ? all
          : head(all, input.rows);

  const refusal =
    rows.length === 0
      ? slice === "tuned"
        ? "the tuned slice is empty, so --tuned has no rows to score; there is no in-sample corpus"
        : `the ${slice} selection resolved to 0 rows, so there is nothing to score`
      : undefined;

  return { slice, rows, ...(refusal === undefined ? {} : { refusal }) };
};
