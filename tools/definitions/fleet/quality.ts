export type QualityEntry = {
  readonly skill: string;
  readonly reason: string;
};

export type QualityLevel = "initiative" | "epic" | "task";

export type QualitySource = {
  readonly level: QualityLevel;
  readonly item: string;
  readonly entries: ReadonlyArray<QualityEntry>;
};

export type QualityReasonSource = {
  readonly level: QualityLevel;
  readonly item: string;
  readonly reason: string;
};

export type EffectiveQualityRow = {
  readonly skill: string;
  readonly reasons: ReadonlyArray<QualityReasonSource>;
};

export type EffectiveQuality = {
  readonly contributions: ReadonlyArray<QualitySource>;
  readonly effective: ReadonlyArray<EffectiveQualityRow>;
  readonly problems: ReadonlyArray<string>;
};

export const effectiveQuality = (
  sources: ReadonlyArray<QualitySource>,
  knownSkills: ReadonlySet<string>,
): EffectiveQuality => {
  const problems: string[] = [];
  const bySkill = new Map<string, QualityReasonSource[]>();
  const seen = new Set<string>();
  for (const source of sources) {
    for (const entry of source.entries) {
      if (!knownSkills.has(entry.skill)) {
        problems.push(`unknown skill: ${entry.skill}`);
      }
      if (seen.has(`${source.level}:${source.item}:${entry.skill}`)) {
        problems.push(`duplicate skill in ${source.level} ${source.item}: ${entry.skill}`);
      }
      seen.add(`${source.level}:${source.item}:${entry.skill}`);
      const reasons = bySkill.get(entry.skill);
      const next = { level: source.level, item: source.item, reason: entry.reason };
      if (reasons === undefined) bySkill.set(entry.skill, [next]);
      else reasons.push(next);
    }
  }
  for (const [skill, reasons] of bySkill) {
    const distinct = new Set(reasons.map((one) => one.reason));
    if (distinct.size > 1) {
      problems.push(`conflicting reason for ${skill}`);
    }
  }
  const effective = [...bySkill.entries()]
    .toSorted((left, right) => left[0].localeCompare(right[0]))
    .map(([skill, reasons]) => ({ skill, reasons }));
  return {
    contributions: sources,
    effective,
    problems: [...new Set(problems)].toSorted(),
  };
};
