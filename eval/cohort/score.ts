export type CohortArmName = "cues" | "no-cues";

export interface CohortTrial {
  readonly arm: CohortArmName;
  readonly scenario: string;
  readonly pass: boolean;
  readonly tokens: number;
  readonly ms: number;
}

export interface ArmSummary {
  readonly arm: CohortArmName;
  readonly runs: number;
  readonly passed: number;
  readonly passRate: number;
  readonly meanTokens: number;
  readonly meanMs: number;
}

const ratioOf = (count: number, total: number): number => (total === 0 ? 0 : count / total);

export const summarizeArm = (
  trials: ReadonlyArray<CohortTrial>,
  arm: CohortArmName,
): ArmSummary => {
  const selected = trials.filter((trial) => trial.arm === arm);
  const runs = selected.length;
  const passed = selected.filter((trial) => trial.pass).length;
  const tokens = selected.reduce((sum, trial) => sum + trial.tokens, 0);
  const ms = selected.reduce((sum, trial) => sum + trial.ms, 0);
  return {
    arm,
    runs,
    passed,
    passRate: ratioOf(passed, runs),
    meanTokens: ratioOf(tokens, runs),
    meanMs: ratioOf(ms, runs),
  };
};

const numberText = (value: number): string =>
  Number.isInteger(value) ? String(value) : value.toFixed(1);

const armLine = (summary: ArmSummary): string =>
  `${summary.arm}: ${summary.passed}/${summary.runs} passed, mean tokens ${numberText(summary.meanTokens)}, mean ms ${numberText(summary.meanMs)}`;

export const formatComparison = (cues: ArmSummary, noCues: ArmSummary): string =>
  [armLine(cues), armLine(noCues)].join("\n");
