#!/usr/bin/env bun
import { Effect } from "effect"
import { rows, tsv } from "../../../eval/fixture"
import { writeMirror } from "../../../eval/mirror"

const ripwire = Bun.which("ripwire")
if (!ripwire) {
  console.error("ripwire not on PATH")
  process.exit(2)
}
const root = `${Bun.env.TMPDIR ?? "/tmp"}/spectre-routing-measure-${process.pid}`
const mirror = `${root}/skills`
const file = `${root}/eval.tsv`
const mirrored = await writeMirror(mirror)
await Bun.write(file, tsv(rows))
const proc = Bun.spawnSync([ripwire, mirror, `--eval-skills=${file}`], { stdout: "pipe", stderr: "pipe" })
const output = `${proc.stdout.toString()}${proc.stderr.toString()}`
await Bun.write(new URL("./skill-routing.txt", import.meta.url), output)
console.log(JSON.stringify({ rows: rows.length, mirrored: mirrored.ours.length, exit: proc.exitCode }, null, 2))
console.log(output.split("\n").slice(0, 30).join("\n"))
