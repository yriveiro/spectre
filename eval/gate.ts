#!/usr/bin/env bun
// The fit gate for a generated batch.
//
// The writer sees the skill id and no description, so some of its rows invent a
// different moment and the blind review drops them. This gate sees the
// description and the sentence and answers keep or reject. It is measured
// against the blind review before it is allowed into the writer: a gate that
// disagrees with the review would reject good rows or keep bad ones.
//
//   SPECTRE_GATE_BATCH=eval/blind6.json SPECTRE_GATE_REVIEW=eval/blind6.review.json \
//     bun eval/gate.ts

import { Effect } from "effect"
import { boot } from "./boot"
import { ref, select } from "./models"

const BATCH = Bun.env.SPECTRE_GATE_BATCH ?? "eval/blind6.json"
const REVIEW = Bun.env.SPECTRE_GATE_REVIEW
const PORT = Number(Bun.env.SPECTRE_GATE_PORT ?? 4620)
const CONCURRENCY = Number(Bun.env.SPECTRE_GATE_CONCURRENCY ?? 4)
const MODEL = Bun.env.SPECTRE_GATE_MODEL ?? "opencode-go/deepseek-v4.1-flash"
const VARIANT = Bun.env.SPECTRE_GATE_VARIANT ?? "high"

type Slice = { rows: Array<{ prompt: string; label: string }> }
type Review = { rows: Array<{ prompt: string; acceptable: ReadonlyArray<string> }> }

const batch = (await Bun.file(BATCH).json()) as Slice
const review = REVIEW === undefined ? undefined : ((await Bun.file(REVIEW).json()) as Review)
const definitions = await Effect.runPromise((await import("../skills/definitions")).load())
const descriptions = new Map(definitions.map((one) => [String(one.id), one.description ?? ""]))
const rows = batch.rows.filter(
  (row) => descriptions.has(row.label) && !row.label.startsWith("neg-"),
)

const ask = (row: { prompt: string; label: string }): string =>
  [
    `A skill has id "${row.label}".`,
    `Its description: ${descriptions.get(row.label) ?? ""}`,
    `A person wrote this sentence at work: "${row.prompt}"`,
    "The skill is acceptable when its stated scope covers the main ask, even if another skill fits better.",
    "Reject only when applying it would need the sentence rewritten.",
    "Reply with exactly keep or reject and nothing else.",
  ].join("\n")

const verdict = (raw: string): "keep" | "reject" | "unreadable" => {
  const text = raw.trim().toLowerCase()
  if (/\breject\b|\bno\b/.test(text)) return "reject"
  if (/\bkeep\b|\byes\b/.test(text)) return "keep"
  return "unreadable"
}

const scratch = `${Bun.env.TMPDIR ?? "/tmp"}/spectre-gate-${process.pid}`
const { client, stop } = await boot({ directory: scratch, port: PORT })
const out: Array<{ prompt: string; label: string; verdict: string }> = []
try {
  const picked = select(await client.models(), { models: MODEL, variant: VARIANT })
  const model = picked.models[0]
  if (model === undefined) throw new Error(`no model matched ${MODEL}#${VARIANT}`)
  console.error(`[gate] ${rows.length} rows, ${ref(model)}, concurrency ${CONCURRENCY}`)

  let next = 0
  const worker = async (): Promise<void> => {
    for (;;) {
      const index = next++
      if (index >= rows.length) return
      const row = rows[index]!
      const session = await client.session.create({
        title: "gate",
        model,
        location: { directory: client.directory },
      })
      try {
        const result = await client.session.generate({ sessionID: session.id, prompt: ask(row) })
        out[index] = { ...row, verdict: verdict(result.text) }
      } catch (cause) {
        out[index] = {
          ...row,
          verdict: `error: ${cause instanceof Error ? cause.message.slice(0, 60) : String(cause)}`,
        }
      } finally {
        await client.session.remove({ sessionID: session.id }).catch(() => {})
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, rows.length) }, worker))
} finally {
  stop()
}

// The blind review is the oracle. `valid` means the label is one of the accepted
// answers for that prompt.
const valid = new Map<string, boolean>()
if (review !== undefined) {
  for (const row of review.rows) {
    const source = rows.find((one) => one.prompt === row.prompt)
    if (source !== undefined) valid.set(source.prompt, row.acceptable.includes(source.label))
  }
}
const compared = out.filter((row) => valid.has(row.prompt))
const kept = compared.filter((row) => row.verdict === "keep")
const agreement = compared.filter((row) => (row.verdict === "keep") === valid.get(row.prompt)).length
const precision = kept.length === 0 ? 0 : kept.filter((row) => valid.get(row.prompt)).length / kept.length
const recall =
  compared.length === 0
    ? 0
    : kept.filter((row) => valid.get(row.prompt)).length /
      Math.max(1, compared.filter((row) => valid.get(row.prompt)).length)

console.log(
  JSON.stringify(
    {
      batch: BATCH,
      review: REVIEW ?? null,
      rows: out.length,
      keep: out.filter((row) => row.verdict === "keep").length,
      reject: out.filter((row) => row.verdict === "reject").length,
      unreadable: out.filter((row) => row.verdict !== "keep" && row.verdict !== "reject").length,
      compared: compared.length,
      agreement: `${agreement}/${compared.length}`,
      precision: Number(precision.toFixed(2)),
      recall: Number(recall.toFixed(2)),
      rowsOut: out,
    },
    null,
    2,
  ),
)
