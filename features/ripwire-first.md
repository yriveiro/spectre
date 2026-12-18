# Ripwire first

Status: tasks E1 to E15 built. E16 is open.

Ripwire is the first instrument of a session. A code search reaches it before a
file read, the first code read of a session waits for it once, and a landing
carries its two measurements. The plugin teaches the moment cues when ripwire is
ready, reroutes the search, and records what each session did. It never blocks a
second time.

## The decision

One pure function decides. `decide(ask, memory, env)` in
`tools/definitions/search/policy.ts` reads one surface of the host, and returns a
verdict with the next `Memory`. Every hook is a reader plus an applier, so the
policy has one home and no hook holds a rule of its own.

Three parts of the design follow from that shape:

- **Discovery rides in `session.context` only when ripwire is ready.** Ready
  sessions append compact moment cues to `contextRule(ready)`, while native
  sessions append only the fallback note and carry zero CLI flags. The full
  `ripwire` skill stays visible through `autoinvoke: true`.
- **The search surface moves the call and widens thin task reads.** The plugin
  renames a code-shaped `grep` or a bare shell `rg` to `spectre_search` and
  rewrites its input, so the model gets the answer in the same turn.
  `spectre_search` uses ripwire 0.7.2's answer-first `--for` default
  (a page 1 capped at 7,000 B for a lookup and 10,000 B for an exploratory
  question, inline key bodies, `<act read="path:l-e,..."/>`, `rows=lines`, and
  `--qsubject` routing), continues pages with `page`, serves symbol bodies via
  `expand` (`--expand=`, windowed with `next=` and `full_next=`), widens
  `<50%` `coverage` answers with file-grain `--limit=40` only when the answer is
  a ranked page (never a routed, tiny or `stop=` answer), and deduplicates
  repeated legends per session via `--legend-seen`.
- **The end of work carries two measurements.** The landing gate refuses the
  first commit, push or PR of a session that holds an unmeasured code edit. A
  completed `tools.spectre.ripwire({ action: "check" })` clears it, while an
  exit 5 or 6 answer returns `status: "partial"` and records no measurement. A
  shell `ripwire` call counts a lookup without writing a measurement, so the
  landing gate stays closed until `check` runs.

Two candidates lost. Prompt attachment of a `ripwire-first` skill paid ~856
persisted tokens on every primary and child session, including native machines
without ripwire. A shell deny costs a turn and answers nothing, because the
reroute answers in the same call.

## The agent gate

The feature belongs to the agents this plugin registers. `agents.ts` answers
whether a session runs as one of them, and every hook surface asks first. A
session on any other agent — `build`, `plan`, `general`, `explore`, or one the
user wrote — keeps what the host gave it: `grep` keeps its name and its
description, no rule joins the request, the first code read goes through, the
commit lands, and nothing writes a usage row. A child spawned as a Spectre agent
carries the feature, and a `general` child does not. A spawn of a stock child
seeds no usage row either, so the report's session count holds only sessions the
feature can report on.

The gate is not a verdict. `decide` never sees a stock agent, because the
question is whose session this is rather than what the search surface should do,
and a rule inside `decide` would claim a policy that no `Ask` describes.

## The surfaces

| Surface | What it reads | What it does |
| ------- | ------------- | ------------ |
| `session.context` | the request tools, the code edits, the measurements, probe health | writes `contextRule(health)` with ready moment cues or the native fallback, plus the end-of-work nudge |
| `session.context` | the tool list | replaces `grep` with `ripgrep` |
| `session.compaction` | the compaction event's session and agent | sets one orient bit for the next Spectre context, which writes `spectre.orient` |
| `tool.execute.before` | `grep`, `ripgrep`, shell, `read`, `edit`, `write`, `subagent` | reroutes a search, counts worker spawns and refuses a third without a pack once, and refuses a gate once |
| `tool.execute.after` | a completed call, and an edited code file | writes the durable usage record, replaces a large `read` result with a signature map or, for a huge code file, an outline of the top three ranked symbols, and appends one contract receipt line after a code `edit` |
| `tools.spectre.ripwire` | edited code (`check`), the task (`pack`), the usage record (`report`), or a view verb (`review`/`map`) | runs `--quality-delta --scope` and `--test-gate --json`, carves a task into `partition` slices, names the session and the missing verb, or runs one taught-only review or map view |

Every hook row above runs only when the session's agent is one `agents/index.ts`
registers. The tools themselves are the exception, because a call to them is the
model's own.

`spectre_search` stays `codemode: false`. A Code Mode tool runs through
`execute`, while the host renders a direct tool in full, beside `ripgrep`, where
the search choice happens. `tools.spectre.ripwire` stays unpinned in Code Mode.

## The eight flows

### 1. A fresh primary session

```text
session.context   the rule and moment cues, with search set from the request tools
grep "retry"      reroute -> spectre_search({ pattern: "retry" })
read pkg/retry.ts pass, already-used
edit pkg/retry.ts pass, editedCode 1
git commit        refuse land once
tools.spectre.ripwire({ action: "check" })  delta 1, test-gate 1, covers true
git commit        pass, measured
```

The context rule gave the policy and moment cues, and the search tool gave the
answer. One `check` call cleared the landing gate.

### 2. A first read before any search

```text
read src/retry.ts refuse read once
read src/retry.ts pass, gate-spent
```

A refusal never costs more than the search that would have answered it, so the
gate spends once. The second call is native and carries no error.

### 3. A shell search

```text
rg -n resolveTool src          reroute, origin shell
rg -n resolveTool src | head   pass, unmappable
grep { pattern: "resolveTool" } pass, already-asked
```

A pipe, a redirect, a second path or a flag the reader does not know leaves the
command alone. A bare search with one pattern and at most one path moves.

### 4. A session with no ripwire on PATH

```text
probe                absent, with the install line and --doctor
session.context      the rule, plus the native note (no CLI moment cues)
grep, read, commit   pass, no-instrument
```

Row 3 of the rule table sits above every gate, so nothing that depends on
ripwire fires when the binary is missing or stale.

### 5. A child session

```text
subagent spawn       pass, subagents 1
child's context      carries contextRule(health) when the child runs as Spectre
```

A child running as a Spectre agent receives the same `session.context` rule and
moment cues. A `general` or `explore` child is a stock session and none of this
reaches it.

### 6. Fan-out after two workers

```text
subagent spawn       pass, spawns 1, subagents 1
subagent spawn       pass, spawns 2, subagents 2
subagent spawn       refuse fanout once, names the pack action
tools.spectre.ripwire({ action: "pack", task, partition })  packed 1
subagent spawn       pass, spawns 4
```

The third worker spawn refuses once until `tools.spectre.ripwire({ action: "pack", task, partition })` returns an exit 0 packet, then the next spawn passes. Resumes, non-worker children and a native session do not count.

### 7. A session that changed no code file

```text
edit README.md  pass, editedCode 0
git commit      pass, nothing-edited
```

A doc edit is not a code edit. It never asks for a measurement and it never
blocks a landing.

### 8. Compaction handoff

```text
session.compaction   set the orient bit for a Spectre session
session.context      take the bit, run ripwire . --handoff --token-budget=400, put spectre.orient
session.context      the entry arrives with the next step, with no second put
session.compaction   set the bit again for the next handoff
```

The compaction hook writes no entry and starts no process. The next
`session.context` consumes the bit once, runs `ripwire . --handoff
--token-budget=400` with a five second timeout, and puts the trimmed raw answer
under `spectre.orient`. The raw answer keeps the schema legend and its
attributes, so at budget 400 a 0.7.2 probe reports `over_ceiling="1"` with
`withheld="1"` and `withheld_rows="4"`. That attribute is a count of dropped
heuristic rows, not their names. Absent or stale ripwire, an empty answer, a
refusal, a timeout, or a missing entry API logs a warning and writes nothing.
`event.system` stays byte-identical.

## The rule table

First match wins, in `decide`. Rows 1 to 3 sit above every other row.

| # | Surface and condition | Verdict |
| - | --------------------- | ------- |
| 1 | context · a code edit with no fresh measurement | prose `end-of-work`, then `contextRule(health)` |
| 2 | context · otherwise | `contextRule(health)` alone, and `search` from the request tools |
| 3 | any other surface · ripwire absent or stale | pass, `no-instrument` |
| 4 | text · `literal: true` | pass, `plain-text` |
| 5 | text · pattern under 3 characters | pass, `too-broad` |
| 6 | text · a plain extension in the path or the include | pass, `plain-text` |
| 7 | text · a newline in the pattern | pass, `plain-text` |
| 8 | text · this pattern was asked before | pass, `already-asked` |
| 9 | text · a phrase with a code token / with a metacharacter / with neither | reroute task / reroute regex / pass `plain-text` |
| 10 | text · no metacharacter / a metacharacter | reroute literal / reroute regex |
| 11 | text · the request holds no `spectre_search` | pass, `search-unavailable` |
| 12 | shell · a command this reader does not know | pass, `not-a-search` |
| 13 | shell · a pipe, a redirect, `;`, `&&`, `$(`, a backtick, `-e`, `-f`, an unknown flag, or more than one path | pass, `unmappable` |
| 14 | shell · pattern under 3 characters | pass, `too-broad` |
| 15 | shell · a plain extension in the path, the include or the pattern | pass, `plain-text` |
| 16 | shell · this pattern was asked before | pass, `already-asked` |
| 17 | shell · the request holds no `spectre_search` | pass, `search-unavailable` |
| 18 | shell · one pattern and at most one path | reroute, origin `shell` |
| 19 | shell · a `ripwire` lookup | pass, `not-a-search`, and the lookup counts without writing a measurement |
| 20 | shell · a landing command with no code edit / a spent gate / a fresh measurement | pass `nothing-edited` / pass `gate-spent` / pass `measured` |
| 21 | shell · `git commit`, `git push`, `gh pr create`, `git merge`, `git rebase --continue` | refuse `land` once |
| 22 | read · not code, outside the root, after a lookup, after a pass, after an edit, or the gate spent | pass with that reason |
| 23 | read · the first code read of a session, with no lookup | refuse `read` once |
| 24 | edit, write, subagent, a completed search | pass, observe only |
| 25 | spawn · a worker spawn with two prior spawns, no pack, and the gate unspent | refuse `fanout` once; otherwise pass and count |

`Memory` holds the session state: the search bit, the lookups, the asked
patterns with their outcome, the reads, the edited paths, the code edit count,
the two measurements, the gates already spent, the subagent count, the worker
spawn count, the receipt attempts, and the observed pack count. `remember` is
the only writer.

A measurement records the code-edit count it ran at, so `fresh` is a comparison
of two integers and not a timestamp. A delta older than the last code edit does
not count, and a doc edit does not invalidate it.

## The enforcement table

| Surface | Verdicts | Fallback | Test row |
| ------- | -------- | -------- | -------- |
| `session.context` | prose, pass | a defect logs a warning and leaves the request unchanged | `test/search/catalogue.test.ts` "the rule once, and the shape of the tools" |
| `grep`, `ripgrep` | reroute, pass | every pass leaves the native call unchanged | `test/search/guard.test.ts` "both ids, plain text, too broad, already-asked, absent" |
| shell `rg`, `git grep`, `grep` | reroute, pass | a pipe, a metacharacter or a second path passes | `test/search/shell.test.ts` "bare `rg` reroutes; `rg | head` passes" |
| shell landing | refuse once, pass | no code edit, gate spent, measurement fresh | `test/search/land-gate.test.ts` "doc only passes; delta only refuses; both fresh passes" |
| `read` | refuse once, pass | not code, outside root, lookup, pass, edit, gate spent | `test/search/read-gate.test.ts` "a README passes; the first code read refuses; the second passes" |
| shell `ripwire` | pass, observe | `--help` and `--version` count nothing | `test/search/land-gate.test.ts` "a shell pair writes no measurement and the landing refuses" |
| `tools.spectre.ripwire` | check, pack, report, review, map | `absent` without ripwire, `nothing-edited` on empty code set, exit `2` reported as `gating`, refused invalid pack input or view shape | `test/search/report.test.ts` "check runs delta and test-gate; report audits sessions", `test/search/pack.test.ts` "fields, answer, summary, Memory.packed and usage packed are recorded", `test/search/views.test.ts` "ripwire review and map handler" |
| `edit`, `write` | pass, observe | no gate; the record is the only output | `test/search/measure.test.ts` "mutation counts and the record holds the path" |
| `edit` receipt | pass, observe | the after hook appends one line on a contract change, never refuses, and caps attempts at 16 per session; a failed or timed-out probe is silent | `test/search/receipt.test.ts` "a contract-change edit appends one receipt line and runs the qualified probes" |
| `subagent` spawn | refuse once, pass | resumes, non-workers and native sessions pass; a pack clears the gate | `test/search/fanout-gate.test.ts` "the third spawn refuses, the fourth passes" |
| `subagent` | pass, observe | no gate on the after hook; the count feeds the report | `test/search/measure.test.ts` "a child counts once; a follow-up does not" |
| `spectre_pr` | no row | `execute.before` sees `execute`, not `spectre_pr` | `test/pr/compose.test.ts` "each measurement gets its own validation row" |

The shell row is a tool rename on `tool.execute.before`, not a rewrite in
`shell.create.before`, because that hook cannot fail. The rename asserts the
`shell` action and the `read` action, since the renamed tool runs a read.

## The capability table

| Verb | Enforced or taught | Entry point |
| ---- | ------------------ | ----------- |
| `--for` | enforced, on the search surface | `spectre_search({ query, page?, budget? })`, class-capped answer-first page 1 with file-grain `--limit=40` widening under `50` `coverage` on a ranked page only |
| `--expand` | tool arm, on the search surface | `spectre_search({ expand })` |
| `--impact` | tool arm, on the search surface | `spectre_search({ impact })`, transitive blast radius with `covered_d=` and `stop=` |
| `--uses` | tool arm, on the search surface | `spectre_search({ uses })`, every read, write, import and extend |
| `--around` | tool arm, on the search surface | `spectre_search({ around })`, ego graph at the default depth and fanout |
| `--at` | tool arm, on the search surface, and read by the post-edit receipt | `spectre_search({ at })`, the innermost enclosing symbol at FILE:LINE with enclosing spans from outermost to innermost; the receipt uses `--at=FILE:LINE` to name the edited symbol |
| `--batch` | tool arm, on the search surface | `spectre_search({ queries })`, up to 8 `{ verb, arg }` lookups in one call |
| `--grep` | enforced, on the search surface | `spectre_search({ pattern })`, and the literal reroute |
| `--regex` | enforced, on the search surface | `spectre_search({ pattern, kind: "regex" })` |
| `--legend-seen` | enforced, on search and check | `legend.ts` tracks 16-hex hashes via `--legend-dict=seen` from `spectre_search`, `tools.spectre.ripwire`, and shell `ripwire` calls |
| `--quality-delta` | enforced, via `check` | `tools.spectre.ripwire({ action: "check", range? })` (16 kinds, dirty-tree `<verdict>`, exit 5 and 6 `partial`, unparsed stdout `partial`; a range scopes to `git diff --name-only --relative`, and a dirty edited path leaves `coversSession` false) |
| `--scope` | enforced, via `check` | safe comma-free paths up to 64, with absolute and `..` paths normalised relative to the session. Unsafe paths run unscoped and leave `coversSession` false |
| `--test-gate` | enforced, via `check` | `tools.spectre.ripwire({ action: "check" })` reports graded rows, floors, caps and graph gauges |
| `--edit-check` | enforced, via the `execute.after` receipt | `tools/definitions/search/receipt.ts` runs `--at` then `--edit-check=<path>:<sym>` after an edit, never refuses, caps attempts at 16 per session, and appends one line on a contract change only |
| `--edit-target-file` | taught only | probed ignored by `--edit-check` on 0.7.2, which still exits 1 `ambiguous`, so the receipt qualifies the selector as `path:sym` |
| `--exemplar` | taught | the `contextRule(ready)` new-symbol cue |
| `--lego` | taught | the `contextRule(ready)` new-symbol cue |
| `--stray-content` | taught | the `contextRule(ready)` branch-cleanup cue |
| `--doctor` | taught, and surfaced by the probe | the `absent` and `stale` notes, and `ripwire/SKILL.md` |
| `--pack-task --partition` | enforced, via `pack` and the spawn gate | `tools.spectre.ripwire({ action: "pack", task, partition })` before a third worker spawn; the report measures it against the worker spawn count |
| `--pr-context`, `--merge-scout`, `--plan-lanes` | taught only, via `action: "review"` | `tools.spectre.ripwire({ action: "review", verb })`; one view per call, never injected into a hook or rule, writes no usage row |
| `--report`, `--mermaid`, `--communities`, `--zoom`, `--owners`, `--tree` | taught only, via `action: "map"` | `tools.spectre.ripwire({ action: "map", verb })`; one view per call, never injected into a hook or rule, writes no usage row |
| `--handoff --token-budget=400` | enforced, via the compaction handoff | `tools/definitions/search/handoff.ts` runs `ripwire . --handoff --token-budget=400` in the next Spectre `session.context` and puts the answer under `spectre.orient` |

No row claims that a hook enforces a verb it cannot see. The landing gate
enforces that both measurements ran after the last change. It does not claim the
report was clean. The post-edit receipt reads `--at` to name the symbol and runs
`--edit-check` with the qualified `path:sym` selector. It appends one line only
when a contract changes, and it never refuses.

## What the gates do not do

Both gates refuse one time. After that refusal they are advisory by design,
because a blocked model must be able to continue and land. This is the F5
finding from the slice 3 crosscheck, and it stays a decision rather than a
defect: the plugin has no measurement of a report's quality, so a second refusal
would block on something it cannot check.

The landing gate checks the act, not the answer. A model can run
`tools.spectre.ripwire({ action: "check" })` with gating rows and still pass
the landing gate. Both `status: "gating"` and the usage report surface those
details explicitly.

## The task list

| # | The state it reached | Where it lives |
| - | -------------------- | -------------- |
| E1 | one pure `decide` over `Ask`, `Memory` and `Env` | `policy.ts`, `test/search/policy.test.ts` |
| E2 | one `Memory`, one `remember`, one reroute map, caps kept | `state.ts`, `test/search/state.test.ts` |
| E3 | pure readers for context, text, shell, read, mutate, subagent, completion | `signals.ts`, `test/search/signals.test.ts` |
| E4 | one applier per verdict; `context.ts`, `guard.ts`, and `attachDiscovery` gone | `apply.ts`, `catalogue.ts`, `test/search/apply.test.ts` |
| E5 | moment cues in `contextRule(ready)` only; native sessions carry zero CLI flags | `policy.ts`, `agents.ts`, `test/search/policy.test.ts` |
| E6 | `spectre_search({ expand })` and `<50` `coverage` auto-widening on a ranked page | `index.ts`, `policy.ts`, `test/search/tool.test.ts` |
| E7 | the full `ripwire` skill visible in every request | `skills/definitions/ripwire/index.ts`, `test/skills/ripwire-map.test.ts` |
| E8 | both text ids reroute, a bare shell search reroutes, the rest passes | `apply.ts`, `policy.ts`, `signals.ts`, `test/search/guard.test.ts`, `test/search/shell.test.ts` |
| E9 | the first code read without a lookup refuses once | `apply.ts`, `policy.ts`, `test/search/read-gate.test.ts` |
| E10 | the landing gate: one refusal, then a covering check | `apply.ts`, `policy.ts`, `signals.ts`, `test/search/land-gate.test.ts` |
| E11 | the `execute.after` usage record, durable and bounded | `measure.ts`, `test/search/measure.test.ts` |
| E12 | `tools.spectre.ripwire` runs `check` (`--quality-delta --scope` + `--test-gate --json`) and `report` | `ripwire.ts`, `test/search/report.test.ts` |
| E13 | the goal contract, the two playbooks and the PR template name both measurements | `goal/contract.ts`, `playbook-autonomous-run`, `playbook-opening-a-pr`, `pr/fields.ts`, `test/goal/contract.test.ts`, `test/pr/compose.test.ts` |
| E14 | one decision in the docs, and the old feature note points here | this file, `ripwire-search.md`, `features/README.md` |
| E15 | one integration test over every decision row, with the absent-binary fallback | `test/ripwire-first.test.ts` |
| E16 | the change lands as one reviewable PR with both measurements in the body | not built |

## Open questions

- Do the ready moment cues move the first-touch rate on their own, or is the read
  gate the primary lever? It is now instrumented: `apply.ts` marks the cue from
  the shaped rule each ready session receives, `UsageRecord` carries optional
  `cue` and `firstTouch` fields, `tools.spectre.ripwire({ action: "report" })`
  returns the cohort comparison and verdict, and `eval/cohort` stages the
  `no-cues` arm. The 749-char MOMENTS block is deleted only after a live verdict
  clears the `insufficient` floor and reads `inert`; no live sweep has run yet.
- Does the shell parser survive aliases and shell functions? It cannot see them.
  The question is whether it misses a search that matters.
- Does the `grep` request rename land in every provider and Code Mode setting?
  The host code says yes. No scripted model proves it yet.
