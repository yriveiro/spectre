# Blind acceptability judge

You receive 55 developer prompts and a catalog of 102 skills. You do not see the
answers any model gave. Your job is to say, for each prompt, which skills are
legitimate answers.

## Inputs

- Prompts: `.spectre/research/evaluation/blind4-prompts.tsv` (index, tab, prompt).
- Catalog: `.spectre/research/evaluation/blind4-catalog.json` (`skills[]`, each
  with `id`, `tier`, `description`). `tier: "rival"` marks an external skill.

Read both files. You may read a skill's `SKILL.md` when its one-line description
is too thin to judge. Do not read `eval/blind4.json`; it holds labels and would
make this judgment circular.

## Rubric

For each prompt:

1. Name the main ask in one short clause.
2. List every skill whose stated scope covers that ask, as `id`. A skill is
   acceptable when applying it to the prompt would be a correct, useful move,
   even if another skill fits better. Reject adjacent-only scope: a skill that
   would need the prompt rewritten to apply is not acceptable.
3. Put the single best-fit id first.
4. Use `[]` only when no skill in the catalog fits.

Allow a rival skill when it fits. Names and tiers are not a reason to reject.
Keep each set small: at most 4 ids. Rank matters only for the first id.

## Output

Write `.spectre/research/evaluation/blind4-acceptable.json` as strict JSON:

```json
{
  "rubric": "scope covers the main ask; adjacent-only rejected; rivals allowed",
  "rows": [
    { "n": 1, "ask": "short clause", "acceptable": ["best-id", "other-id"], "why": "one line" }
  ]
}
```

Include all 55 rows in prompt order. Write the file, then report the number of
rows and the number with an empty set.
