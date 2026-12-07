#!/usr/bin/env bun
import { writeMirror } from "../../../eval/mirror"

const slicePath = Bun.env.SPECTRE_SKILL_SLICE ?? "eval/blind4.json"
const label = Bun.env.SPECTRE_SKILL_LABEL ?? "blind4"
const batch = await Bun.file(slicePath).json() as {
  rows: Array<{ prompt: string; label: string; provenance: "judged" }>
  negatives: Array<{ prompt: string; label: "none"; provenance: "neg" }>
}
const rows = [...batch.rows, ...batch.negatives]
const ripwire = Bun.which("ripwire")
if (!ripwire) {
  console.error("ripwire not on PATH")
  process.exit(2)
}
const root = `${Bun.env.TMPDIR ?? "/tmp"}/spectre-routing-${label}-${process.pid}`
const mirror = `${root}/skills`
const file = `${root}/eval.tsv`
const mirrored = await writeMirror(mirror)
await Bun.write(file, rows.map((row) => `${row.prompt}\t${row.label}\t${row.provenance}`).join("\n") + "\n")
const proc = Bun.spawnSync([ripwire, mirror, `--eval-skills=${file}`], { stdout: "pipe", stderr: "pipe" })
const output = `${proc.stdout.toString()}${proc.stderr.toString()}`
await Bun.write(new URL(`./skill-routing-${label}.txt`, import.meta.url), output)
console.log(JSON.stringify({ slice: slicePath, label, rows: rows.length, positives: batch.rows.length, negatives: batch.negatives.length, mirrored: mirrored.ours.length, exit: proc.exitCode }, null, 2))
console.log(output.split("\n").slice(0, 18).join("\n"))
