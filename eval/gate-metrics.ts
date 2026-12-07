export type GateRow = { readonly prompt: string; readonly verdict: string };

export type GateMetrics = {
  readonly compared: number;
  readonly agreement: number;
  readonly precision: number;
  readonly recall: number;
  readonly unreadable: number;
};

/**
 * Agreement and precision count only the rows whose verdict is a clear keep or
 * reject. An unreadable answer is not a rejection, so it cannot agree with an
 * oracle that rejects.
 */
export const gateMetrics = (
  rows: ReadonlyArray<GateRow>,
  valid: ReadonlyMap<string, boolean>,
): GateMetrics => {
  const compared = rows.filter(
    (row) => valid.has(row.prompt) && (row.verdict === "keep" || row.verdict === "reject"),
  );
  const kept = compared.filter((row) => row.verdict === "keep");
  const real = kept.filter((row) => valid.get(row.prompt) === true);
  const validTotal = compared.filter((row) => valid.get(row.prompt) === true).length;
  return {
    compared: compared.length,
    agreement: compared.filter((row) => (row.verdict === "keep") === valid.get(row.prompt)).length,
    precision: kept.length === 0 ? 0 : real.length / kept.length,
    recall: compared.length === 0 ? 0 : real.length / Math.max(1, validTotal),
    unreadable: rows.filter((row) => row.verdict !== "keep" && row.verdict !== "reject").length,
  };
};
