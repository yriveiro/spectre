#!/usr/bin/env bun
// Score a live run three ways:
//   1. exact hit@1 against the generated label
//   2. label validity: is the label itself an acceptable answer?
//   3. acceptable pick: did the model pick any skill the blind judge allows?
//
// The first number is the one the harness has reported. The other two show how
// much of the first number comes from bad labels rather than bad routing.

type Acceptable = {
  rows: Array<{ n: number; ask: string; acceptable: string[]; why: string }>
}
type Slice = {
  rows: Array<{ prompt: string; label: string; provenance: string }>
}
type Prediction = { prompt: string; got: string; via: string }
type Run = {
  slice: string
  arms: Array<{ name: string; predictions: Prediction[] }>
}

const RUN = Bun.env.SPECTRE_SCORE_RUN ?? "eval/blind4-run2.json"
const SLICE = Bun.env.SPECTRE_SCORE_SLICE ?? "eval/blind4.json"
const ACCEPTABLE = Bun.env.SPECTRE_SCORE_ACCEPTABLE ?? ".spectre/research/evaluation/blind4-acceptable.json"
const ARM = Bun.env.SPECTRE_SCORE_ARM ?? "model:opencode-go/deepseek-v4.1-flash#high"

const percent = (n: number, d: number) => (d === 0 ? "0.0%" : `${((100 * n) / d).toFixed(1)}%`)

const slice = (await Bun.file(SLICE).json()) as Slice
const judge = (await Bun.file(ACCEPTABLE).json()) as Acceptable
const run = (await Bun.file(RUN).json()) as Run
const arm = run.arms.find((a) => a.name === ARM)
if (arm === undefined) throw new Error(`run has no arm ${ARM}; has ${run.arms.map((a) => a.name).join(", ")}`)
if (judge.rows.length !== slice.rows.length)
  throw new Error(`judge has ${judge.rows.length} rows, slice has ${slice.rows.length}`)

const byPrompt = new Map(arm.predictions.map((p) => [p.prompt, p.got]))
const labelOf = new Map(slice.rows.map((r) => [r.prompt, r.label]))
const allowedOf = new Map<number, Set<string>>()
const promptAt = new Map<number, string>()
for (const row of judge.rows) {
  const prompt = slice.rows[row.n - 1]!.prompt
  promptAt.set(row.n, prompt)
  allowedOf.set(row.n, new Set(row.acceptable))
}

let exact = 0
let validLabels = 0
let acceptableHits = 0
let acceptableOnValid = 0
let emptySets = 0
let unpicked = 0
const invalid: Array<{ n: number; prompt: string; label: string; acceptable: string[] }> = []
const unfairMisses: Array<{ n: number; prompt: string; got: string; acceptable: string[]; label: string }> = []

for (const [n, prompt] of promptAt) {
  const label = labelOf.get(prompt)
  if (label === undefined) throw new Error(`prompt ${n} is not in the slice`)
  const allowed = allowedOf.get(n)!
  const got = byPrompt.get(prompt) ?? "<missing>"
  const exactHit = got.split(",").map((s) => s.trim()).includes(label)
  const labelValid = allowed.has(label)
  const accepted = allowed.has(got)
  if (exactHit) exact++
  if (labelValid) validLabels++
  if (accepted) acceptableHits++
  if (accepted && labelValid) acceptableOnValid++
  if (allowed.size === 0) emptySets++
  if (got === "none" || got === "<missing>") unpicked++
  if (!labelValid) invalid.push({ n, prompt, label, acceptable: [...allowed] })
  if (!accepted && labelValid)
    unfairMisses.push({ n, prompt, got, acceptable: [...allowed], label })
}

const rows = judge.rows.length
console.log(
  JSON.stringify(
    {
      run: RUN,
      slice: run.slice,
      arm: ARM,
      rows,
      exact: `${exact}/${rows} = ${percent(exact, rows)}`,
      labelValid: `${validLabels}/${rows} = ${percent(validLabels, rows)}`,
      acceptable: `${acceptableHits}/${rows} = ${percent(acceptableHits, rows)}`,
      emptySets,
      unpicked,
      exactOnValidLabels: `${exact}/${validLabels} = ${percent(exact, validLabels)}`,
      acceptableOnValidLabels: `${acceptableOnValid}/${validLabels} = ${percent(acceptableOnValid, validLabels)}`,
    },
    null,
    2,
  ),
)

if (invalid.length > 0) {
  console.log(`\nInvalid labels (${invalid.length}): the label is not an acceptable answer`)
  for (const row of invalid)
    console.log(`  ${row.n}. ${row.prompt}\n     label ${row.label}; acceptable ${row.acceptable.join(", ") || "none"}`)
}

if (unfairMisses.length > 0) {
  console.log(`\nRouting misses with a valid label (${unfairMisses.length}): a legal answer existed`)
  for (const row of unfairMisses)
    console.log(`  ${row.n}. ${row.prompt}\n     got ${row.got}; wanted ${row.label}; allowed ${row.acceptable.join(", ")}`)
}
