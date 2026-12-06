#!/usr/bin/env bun
/**
 * Measures tools.spectre.skills ranking quality on the same eval corpus the
 * routing eval uses, by calling the tool's own rankSkills(). Read-only: it
 * imports the repository, writes nothing there.
 */
import { Effect } from "effect";
import {
  heldOut,
  rows,
  tuned,
} from "/Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive/eval/fixture";
import { load } from "/Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive/skills/definitions";
import { rankSkills } from "/Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive/tools/definitions/skills/rank";

const skills = await Effect.runPromise(load());

const positives = rows.filter((r) => r.provenance !== "neg");
const negatives = rows.filter((r) => r.provenance === "neg");
const labelsOf = (row: (typeof rows)[number]) =>
  row.label.split(",").map((s) => s.trim()).filter(Boolean);

let hit1 = 0;
let hit2 = 0;
let rr = 0;
const perSkill = new Map<string, { rows: number; won: number; missed: number }>();

for (const row of positives) {
  const labels = labelsOf(row);
  for (const l of labels) {
    const e = perSkill.get(l) ?? { rows: 0, won: 0, missed: 0 };
    e.rows += 1;
    perSkill.set(l, e);
  }
  const { hits } = rankSkills(skills, { query: row.prompt, limit: 5 });
  const ids = hits.map((h) => h.skill.id);
  const rank = ids.findIndex((id) => labels.includes(id));
  if (rank === 0) hit1 += 1;
  if (rank >= 0 && rank < 2) hit2 += 1;
  if (rank >= 0) rr += 1 / (rank + 1);
  for (const l of labels) {
    const e = perSkill.get(l)!;
    if (rank === 0) e.won += 1;
    else e.missed += 1;
  }
}

// Negatives: does the tool abstain? rankSkills always returns hits, so measure
// whether the top hit's score clears the corpus median top-1 score of positives.
let negTop = 0;
const positiveTopScores: number[] = [];
for (const row of positives) {
  const { hits } = rankSkills(skills, { query: row.prompt, limit: 1 });
  if (hits[0] !== undefined) positiveTopScores.push(hits[0].score);
}
positiveTopScores.sort((a, b) => a - b);
const median = positiveTopScores[Math.floor(positiveTopScores.length / 2)] ?? 0;
for (const row of negatives) {
  const { hits } = rankSkills(skills, { query: row.prompt, limit: 1 });
  const top = hits[0];
  if (top !== undefined && top.score >= median) negTop += 1;
}

const arm = (name: string, set: ReadonlyArray<(typeof rows)[number]>) => {
  const pos = set.filter((r) => r.provenance !== "neg");
  let h1 = 0;
  let h2 = 0;
  let m = 0;
  for (const row of pos) {
    const labels = labelsOf(row);
    const { hits } = rankSkills(skills, { query: row.prompt, limit: 5 });
    const ids = hits.map((h) => h.skill.id);
    const rank = ids.findIndex((id) => labels.includes(id));
    if (rank === 0) h1 += 1;
    if (rank >= 0 && rank < 2) h2 += 1;
    if (rank >= 0) m += 1 / (rank + 1);
  }
  return {
    arm: name,
    positives: pos.length,
    hit1: pos.length === 0 ? "n/a" : `${h1}/${pos.length} = ${((100 * h1) / pos.length).toFixed(1)}%`,
    hit2: pos.length === 0 ? "n/a" : `${h2}/${pos.length} = ${((100 * h2) / pos.length).toFixed(1)}%`,
    mrr: pos.length === 0 ? "n/a" : (m / pos.length).toFixed(3),
  };
};

const pct = (n: number, d: number) => `${((100 * n) / d).toFixed(1)}%`;
console.log(
  JSON.stringify(
    {
      skills: skills.length,
      positiveRows: positives.length,
      negativeRows: negatives.length,
      hit1: `${hit1}/${positives.length} = ${pct(hit1, positives.length)}`,
      hit2: `${hit2}/${positives.length} = ${pct(hit2, positives.length)}`,
      mrr: (rr / positives.length).toFixed(3),
      negativesAboveMedianTopScore: `${negTop}/${negatives.length} = ${pct(negTop, negatives.length)}`,
      medianPositiveTopScore: median.toFixed(3),
      rowsWithZeroPermittedCandidates: [...perSkill.entries()]
        .filter(([, e]) => e.rows === 0)
        .map(([id]) => id).length,
      skillsWithNoPositiveRow: skills.filter((s) => (perSkill.get(s.id)?.rows ?? 0) === 0).length,
      splits: [
        arm("all positives", positives),
        arm("tuned prompts", tuned),
        arm("held-out prompts", heldOut),
        arm("judged provenance", positives.filter((r) => r.provenance === "judged")),
        arm("desc provenance", positives.filter((r) => r.provenance === "desc")),
      ],
    },
    null,
    2,
  ),
);
