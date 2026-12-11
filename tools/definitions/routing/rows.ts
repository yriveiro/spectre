/** One copy of the rungs spread every row builder needs. */
export const copyRungs = (rungs: ReadonlyArray<string>): Array<string> => [...rungs];

/** One copy of the cost pair every row builder carries. */
export const costPair = (input: number, output: number): { input: number; output: number } => ({
  input,
  output,
});

/** The rungs an output row carries, whether from a pick or a candidate. */
export const outputRungs = (rungs: ReadonlyArray<string>): Array<string> => copyRungs(rungs);

/** The identity every allowlist row carries, with or without catalogue detail. */
export const rowShell = (
  name: string,
  model: string,
  priority: number,
): { name: string; model: string; priority: number } => ({ name, model, priority });
