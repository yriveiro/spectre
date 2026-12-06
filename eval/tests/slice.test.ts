import { describe, expect, test } from "bun:test"
import { parseSlice } from "../slice"

const positive = { prompt: "one thing", label: "skill-a", provenance: "judged" as const }
const negative = { prompt: "another thing", label: "none", provenance: "neg" as const }

describe("named eval slice", () => {
  test("reads positives then negatives, in file order", () => {
    const rows = parseSlice({ rows: [positive], negatives: [negative] })
    expect(rows).toEqual([positive, negative])
  })

  test("refuses a slice with no positive rows", () => {
    expect(() => parseSlice({ rows: [], negatives: [negative] })).toThrow("no positive rows")
  })

  test("refuses a row that is missing a field", () => {
    expect(() => parseSlice({ rows: [{ prompt: "x", label: "y" }], negatives: [] })).toThrow(
      "not { prompt, label, provenance }",
    )
  })

  test("refuses a duplicate prompt", () => {
    expect(() => parseSlice({ rows: [positive, positive], negatives: [] })).toThrow("repeats a prompt")
  })
})
