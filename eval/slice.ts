import type { Row } from "./fixture"

type Json = Record<string, unknown>
const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null
const isRow = (value: unknown): value is Row => {
  if (!isObject(value)) return false
  return (
    typeof value.prompt === "string" &&
    value.prompt.length > 0 &&
    typeof value.label === "string" &&
    value.label.length > 0 &&
    (value.provenance === "judged" || value.provenance === "neg")
  )
}

/**
 * Read a named slice. The shape is the same as `eval/blind4.json`: positive rows
 * under `rows`, negative rows under `negatives`. The returned array is positive
 * rows first, so the score reads the same rows the file does.
 */
export const parseSlice = (value: unknown): ReadonlyArray<Row> => {
  if (!isObject(value)) throw new Error("slice must be an object")
  const rows = value.rows
  const negatives = value.negatives
  if (!Array.isArray(rows)) throw new Error("slice.rows must be an array")
  if (!Array.isArray(negatives)) throw new Error("slice.negatives must be an array")
  const all = [...rows, ...negatives]
  const bad = all.findIndex((row) => !isRow(row))
  if (bad >= 0) throw new Error(`slice row ${bad} is not { prompt, label, provenance }`)
  const positive = rows.filter((row) => row.provenance !== "neg")
  if (positive.length === 0) throw new Error("slice has no positive rows")
  const prompts = new Set<string>()
  for (const row of all as Row[]) {
    if (prompts.has(row.prompt)) throw new Error(`slice repeats a prompt: ${row.prompt}`)
    prompts.add(row.prompt)
  }
  return all as Row[]
}

export const readSlice = async (path: string): Promise<ReadonlyArray<Row>> =>
  parseSlice(await Bun.file(path).json())
