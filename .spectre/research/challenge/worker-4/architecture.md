# Worker 4 architecture: memory, audit, friction, history, evals

Every path named below was read at `v2.4.5` in the OpenCode reference repo with
`git show v2.4.5:<path>`. Spectre paths are read from this worktree. The six-part
sketch is per capability, in the order of `decisions.json`.

---

## brain-memory — keep

### 1. Usage first

- `playbook-brain` Phase A: "Recall first, always. One
  `tools.spectre.brain({action:"recall"})` before answering a question about this
  project's history, decisions or gotchas."
- A session that just learned something: `tools.spectre.brain({action:"assert",
  kind:"gotcha", subject:["tools/definitions/brain/inject.ts"], claim:"..."})`.
- `mnemonic` is spawned for a sweep; it calls `assert`, `relate`, `supersede` and
  `demote` and never edits a neuron.

### 2. Data

Records on disk under `.spectre/brain/`:

- Neuron: immutable Markdown at `neurons/<ulid>.md`, frontmatter
  `{id, kind, claim, subject[], at}` plus an optional body.
- Synapse: one append-only NDJSON row in `synapses.ndjson`, `{kind, from, to?,
  why, at, until?}`. Forgetting is `until`; there is no delete or rewrite.

Flow through signatures:

- `Recall {action?", query, subject?, budget?}` → `Recalled {status, claims[{id,
  kind, claim, subject, at, path}], edges[{kind, from, to?, why, at, until?}],
  sources, problems, clipped}`. Bodies never cross this boundary.
- `Assert → Asserted` adds `evidence[]` derived from git co-change, last-touched
  and churn; a missing `subject` path is a `rejected` answer, not an error.
- The prompt hook builds `Index {key, claims[], totalOnDisk, cap}` where
  `key = role:latestMtime:claimCount:hash(headlines)`, then renders a
  `<UNTRUSTED_CONTENT>` block capped at `CORTEX_CAP = 600` or `WORKER_CAP = 250`.

### 3. Seams

- `SessionHooks["prompt"]` — `packages/plugin/src/effect/session.ts:210`.
  Brain filters `mnemonic` and `nocturna` sessions and keys worker mode off
  `info.parentID`.
- `ctx.session.instructions.entry.put` — `packages/plugin/src/effect/session.ts:245`;
  typed by `ExperimentalSessionInstructionsEntryPutOperation` in
  `packages/client/src/effect/api/api.ts:475`.
- `InstructionEntry.Key` — `packages/schema/src/instruction-entry.ts:10`, regex
  `^[a-z0-9][a-z0-9._-]*$`; `spectre.brain` is valid. `MaxValueBytes = 256 KiB`
  at `:30`.
- `ctx.experimental.artifact` — `packages/plugin/src/effect/artifact.ts:25-51`,
  available but unused by the brain command.

### 4. Module map

- `tools/definitions/brain/index.ts` — action schemas, dispatch, description,
  tool registration.
- `ledger.ts` / `neuron.ts` — file layout, minting, append-only edges.
- `standing.ts` — resolves supersedes/demotions into active claims; invalid
  edges become problems.
- `recall.ts` — ranking and budget clipping.
- `evidence.ts` — git co-change evidence for a claim's subjects.
- `snapshot.ts` — totals, anomalies, latent bridges for `status` and the command.
- `inject.ts` — prompt subscription, cortex window, per-session `seen` cache.
- `commands/definitions/brain` — composes a canvas from the snapshot through the
  `canvas` skill; `agents/definitions/mnemonic.ts` — the only writer persona;
  `skills/definitions/playbook-brain` — the operator procedure.
- Deleted: nothing.

### 5. Rationale

The problem is a fact the checkout cannot show: why a shape exists, what bit the
last session, which surfaces are one feature. The host has no memory store; its
nearest surface is a static instruction file. The shape therefore keeps claims
as plain files, relations as append-only edges, and uses the host's instruction
entry only as the delivery tube. The alternative that lost is "put it in
`AGENTS.md`": static text cannot be ranked against the prompt, has no
supersede/demote edges, and no per-claim evidence. The tradeoff accepted is one
always-on block per session: measured at 593 tokens for a root session and 246
for a subagent on this worktree's 56-neuron brain, with a 600/250 cap. First
build is the existing ledger plus `recall`; it is measured by 96 passing tests
and by the three-query real-brain run in `report.md`.

### 6. Fit

The current shape matches this sketch. The only change the sketch leaves open is
publishing the command's canvas through `ctx.experimental.artifact` instead of the
in-repo canvas tool; that is not required for the memory capability to hold.

---

## nocturna-audit — keep

### 1. Usage first

- "Why did last week's sessions burn so many tokens?"
  `tools.spectre.nocturna({action:"collect", days:7})`.
- "Show me the turns in the two failing sessions."
  `tools.spectre.nocturna({action:"inspect", sessions:[...]})`.
- After auditing: `tools.spectre.nocturna({action:"mark", sessions:[...]})`, so
  the next collection skips them until `updatedAt` moves.

### 2. Data

`SessionDigest` carries `{id, parentID?, agent?, model?, title?, outcome?,
createdAt, updatedAt, cost, tokens{input, output, reasoning, cacheRead,
cacheWrite}, compacted, userTurns, assistantSteps, compactions, retries,
subagentsSpawned, shellFailed, skillsLoaded[], tools[{name, calls, errors,
sampleError?}], anomalyScore, telemetryCoverage, telemetryPartial?}`.

Flow:

- `ctx.session.list({project, order:"desc", limit:100, cursor})` supplies
  `Session.Info` rows; ranking uses `outcome`, active tokens and `cost` before
  any message replay.
- `ctx.session.context({sessionID})` returns `SessionMessage.Info[]`; `digest.ts`
  tallies tool parts, retries, compactions, shell exits, subagent spawns and
  skill loads.
- Live skill telemetry is subscribed from `ctx.event` and stored per session
  under `nocturna:skill:v1:<sessionID>`; the watermark ledger is
  `nocturna:<project>`.
- Output is totals, tool stats, skill coverage, papercut rollup, and a ranked
  pending list; `mark` writes `{session, updatedAt, analyzedAt}` rows.

### 3. Seams

- `SessionDomain.list` — `packages/plugin/src/effect/session.ts:228`;
  `SessionListInput`/`Output` — `packages/client/src/effect/api/api.ts:135-153`.
- `ctx.session.context` — `packages/client/src/effect/api/api.ts:291-293`
  (`SessionContextOutput = ReadonlyArray<SessionMessage.Info>`); included in
  `SessionDomain` at `packages/plugin/src/effect/session.ts:238-248`.
- `EventDomain.subscribe({types})` — `packages/plugin/src/effect/event.ts:6-10`;
  nocturna already passes `TELEMETRY_EVENT_TYPES`.
- `StorageDomain` — `packages/plugin/src/effect/storage.ts:1-12`.
- `SessionHooks["experimental.idle"]` — `packages/plugin/src/effect/session.ts:191-223`,
  available but not used to trigger collection.

### 4. Module map

- `tools/definitions/nocturna/index.ts` — input union (`collect|inspect|mark`),
  window scan, aggregation, tool registration.
- `digest.ts` — message tally and anomaly score.
- `telemetry.ts` — event subscription, skill-load and step attribution.
- `telemetry-store.ts` — per-session telemetry schema, retention, pruning.
- `ledger.ts` — per-project analyzed watermarks.
- `agents/definitions/nocturna.ts` — the read-only audit persona.
- Deleted: nothing.

### 5. Rationale

The problem is finding waste across sessions the user has already run. The host
now supplies the window and the per-session totals: `Session.Info` carries cost,
token totals, outcome and all five timestamps, and `session.list` is paginated
and filterable. What the host does not supply is the per-message tally that
names the waste: tool errors, retries, compactions, shell failures, skill loads.
The shape therefore ranks on host totals first and replays messages only for
sessions it intends to report. The alternative that lost is "report only what
`Session.Info` has": cost and outcome alone cannot say which tool failed or
which skill loaded. The tradeoff accepted is message replay per pending session.
First build is `collect` + `inspect`; it is measured by 27 passing tests and the
host field citation in `report.md`.

### 6. Fit

The current shape matches this sketch. `collect` already pages
`ctx.session.list`, ranks with `Session.Info.outcome/tokens/cost`, and reads
`ctx.session.context` only for the sessions it digests. Wiring
`experimental.idle` to keep telemetry current is an option, not a needed change.

---

## papercuts-friction — keep

### 1. Usage first

- Before retrying a broken tool: `tools.spectre.papercuts({action:"query",
  target:"tools.spectre.worktrees"})`.
- Mid-session: `tools.spectre.papercuts({action:"log", targetKind:"tool",
  target:"tools.spectre.history", tried:"...", expected:"...", actual:"...",
  suggestedFix:"..."})`.
- After a fix lands: `tools.spectre.papercuts({action:"resolve", groupId,
  status:"resolved"})`.

### 2. Data

- Occurrence: `{v, id, groupId, targetKind, target, canonicalTarget, tried,
  expected, actual, suggestedFix?, workaround?, context?, projectId, repo,
  sessionID?, agent?, opencodeVersion, at}`.
- State event: `{v, id, groupId, status, resolution?, workaround?,
  fixedInVersion?, projectId, repo, sessionID?, agent?, at}`; `foldEvents`
  produces `FoldedGroup {groupId, status, reopened, targetKind, target,
  canonicalTarget, occurrences, sessions, projects, repos[], projectIds,
  firstSeenAt, lastSeenAt, resolvedAt?, latestTried, latestExpected,
  latestActual, suggestedFix?}`.
- Query result: `{status:"queried", totalMatched, openGroups, resolvedGroups,
  scanTruncated, items[], problems[]}`. A log result adds `wrote, deduplicated,
  alreadyLoggedInSession, reopened, saturated, occurrences, projects, repos,
  knownWorkaround?, previousResolution?`.

Flow:

- `canonicalizeTarget` and `computeGroupId` make dedup deterministic before any
  write.
- `redact.ts` truncates fields, redacts secrets, sanitizes display text and
  fences stored text as untrusted.
- `store.ts` scans `papercut:v1:s:` and `papercut:v1:o:` prefixes under
  `ctx.storage`, folds events, applies caps, and writes under a one-permit
  semaphore.

### 3. Seams

- `StorageDomain.get/set/remove/scan` — `packages/plugin/src/effect/storage.ts:1-12`;
  the namespace is `plugin:<hex plugin id>:` from
  `packages/core/src/plugin/host.ts:771`, global to the plugin and not scoped to
  a project.
- `Location.Info.project.{id,directory,canonical}` —
  `packages/schema/src/location.ts:18-24`; `project.id` and `canonical` are the
  cross-project coordinates on every record.
- `ctx.app` — `packages/plugin/src/effect/plugin.ts:29`, stamped as the host
  version.

### 4. Module map

- `tools/definitions/papercuts/index.ts` — action schemas, query/log/resolve,
  rollup export used by nocturna.
- `normalize.ts` — canonical target, group id, BM25.
- `fold.ts` — event→group folding and ordering.
- `redact.ts` — field limits, secret redaction, untrusted fencing.
- `store.ts` — storage scan, write locks, caps, retention and recovery pruning.
- Deleted: nothing.

### 5. Rationale

The problem is that a workaround discovered in one repository is invisible in the
next. The host supplies exactly the storage shape this needs: a plugin-scoped
namespace that is not keyed to the project, with prefix scan and pagination. It
supplies nothing for deterministic grouping, BM25 lookup, redaction, or
retention. The alternative that lost is per-project storage: a workaround found
in one checkout would not appear in another, which defeats the capability. The
tradeoff accepted is one global store with hard caps (`2,000` state rows,
`4,000` occurrence rows, 90-day resolved retention) and a single write permit.
First build is the log/query pair; it is measured by 18 passing tests and the
host namespace citation in `report.md`.

### 6. Fit

The current shape matches this sketch. The store is global, every record names
its project, and dedup happens before the write. No structural change is
required.

---

## history — keep

### 1. Usage first

- `tools.spectre.history({path:"src/auth/session.ts", line:88})` — who last
  touched the line, and what the commit said.
- `tools.spectre.history({path:"src/auth/session.ts", matches:"rotateRefresh"})`
  — the pickaxe: which commit added or removed the text nobody explained.
- `why` Phase A reads `h.bodies`: `0` means git holds no rationale for the file.

### 2. Data

`Report` = `{path, found, introducedBy?, commits[{sha, short, date, author,
subject, body, reverts}], blame?{line, sha, author, date, summary},
ownership?{commits, authors, major{author, commits, share}, minor}, reverts,
authors[], first?, last?, bodies, problems?}`.

Flow:

- `git ls-files --error-unmatch` decides `found`; a missing path returns a
  problem, not a throw.
- `git log --format=... -- <file>` produces commits and bodies, bounded by
  `limit` and `maxBodyChars`.
- `git log --diff-filter=A --max-count=1` produces `introducedBy`.
- `git blame --line-porcelain -L n,n` produces the line row.
- Ownership is computed over every commit in the file, not the returned window;
  `minor` counts authors under 5%.
- Problems are text: an untracked file, a failed blame, or a file whose last 90
  days hold most of its commits ("its shape is still moving").

### 3. Seams

- `Tool.Info` registration and `Options.codemode.idempotent` —
  `packages/schema/src/tool.ts:69-90` and `:168-172`; the tool is a pure read.
- No host history API. `ctx.vcs` stops at `info/base/branches/status/diff`
  (`packages/plugin/src/effect/vcs.ts:6-33`); `ctx.shell` is only a
  `create.before` hook (`packages/plugin/src/effect/shell.ts:3-14`).
- Execution uses `Bun.spawn(["git", ...])` in
  `tools/definitions/history/read.ts:53-64`, inside the project directory; the
  tool declares `permission: "read"`.

### 4. Module map

- `tools/definitions/history/index.ts` — input/output schemas, description,
  tool registration.
- `read.ts` — git invocations, ownership math, report assembly.
- `parse.ts` — log and blame-porcelain parsers, `FORMAT`.
- `skills/definitions/why` — the procedure that reads `bodies`, `introducedBy`
  and `matches` and sorts evidence into direct, circumstantial, or not evidence.
- Deleted: nothing.

### 5. Rationale

The problem is that a line's reason is not in the tree, and the host exposes no
history surface. The shape puts every git read the question needs behind one
structured call and returns the diagnostics (`bodies`, `problems`, `minor`) that
tell the reader whether git can answer at all. The alternative that lost is
"delete the tool, let the shell run `git log`": that is 3-5 turns of unstructured
text per question and no ownership math. The tradeoff accepted is 991 tokens for
the tool plus a subprocess; the `why` skill is 1,449 tokens. First build is the
log/blame/pickaxe report; it is measured by 26 passing tests and the real-file
run in `report.md` (9 commits, 8 bodies, blame found, 0 problems).

### 6. Fit

The current shape matches this sketch. The tool already registers as an
idempotent Code Mode read and already treats "git does not say" as a report, not
an error.

---

## evals — redesign

### 1. Usage first

- A maintainer rewrote `principle-evidence`'s description and asks which of the
  two versions a prompt like "settle these two designs with an oracle" routes to.
- The same maintainer wants the answer without reading both descriptions, and
  wants to promote the winner only if the difference survives blinding.
- The harness author runs the routing measurement over the 178-row corpus and
  wants per-skill rows for the candidate.

### 2. Data

- Corpus row: `{prompt, label, provenance: "judged"|"desc", negative?}`;
  `rows` is 178 rows, 160 positive and 18 negative.
- Arm result: `{arm, hit@1, hit@2, mrr, sepAuc, oracleThreshold, perSkill[]}`;
  the bm25-desc row is hit@1 0.969, hit@2 0.994, MRR 0.983, AUC 0.944.
- Experiment: `{variant, rubric[], seats[{candidate, model, sessionID, dir}],
  judge{model, scores[]}, decision}`. The read set becomes
  `{sessionID, pathsRead[], toolCalls[]}` derived from the host transcript
  instead of a candidate's prose claim.

Flow after the redesign:

1. Build one sanitized seat directory per candidate; no eval vocabulary in any
   path or prompt.
2. Run each candidate in a real session on the same model family pair.
3. Read `ctx.session.context({sessionID})` for each seat, extract the tool parts
   that name a path, and store `pathsRead[]`.
4. Ask a judge on another family a `score` question per rubric criterion with
   `ai.decision.generate`, blind to seat label.
5. Compare judge ordering with the routing arm's hit for the prompt, and report
   the disagreement.

### 3. Seams

- `ai.decision.generate` — `packages/ai/src/decision.ts:326-340`;
  `ScoreQuestion {name, type:"score", instructions, levels[]}` at `:71-77`;
  `ScoreAnswer {score, probabilities, confidence}` at `:116-123`; exported as
  `ai.decision` in `packages/ai/src/effect.ts:8-19`.
- `ctx.session.context` — `packages/client/src/effect/api/api.ts:291-293`
  returns every `SessionMessage.Info`; `SessionDomain` includes `context` at
  `packages/plugin/src/effect/session.ts:238-248`.
- `ctx.experimental.generate` — `packages/plugin/src/effect/plugin.ts:40`, a
  stateless judge call with no tools or history.
- `ctx.experimental.artifact` — `packages/plugin/src/effect/artifact.ts:25-51`,
  for publishing the experiment report instead of writing ad-hoc files.
- Routing measurement: `.spectre/research/evaluation/measure-skill-routing.ts`
  writes a mirrored skill tree and calls `ripwire --eval-skills`; the corpus is
  `eval/fixture.ts`.

### 4. Module map

- `skills/definitions/playbook-eval/SKILL.md` — the blinded procedure. After
  the redesign, Phase F stops telling candidates to list what they read and
  reads the host transcript instead; Phase E asks the judge one typed `score`
  question per criterion instead of free-form prose.
- `eval/` — the repository harness: `fixture.ts`, `routing/`, `ablation/`,
  `delegation/`, `score.ts`, `report.ts`. It stays the source of routing numbers.
- `.spectre/research/evaluation/measure-skill-routing.ts` — the reproducible
  routing run.
- Deleted: the playbook's self-report instructions and the "there is no
  transcript store here" premise. No harness module is deleted.

### 5. Rationale

The problem is a promotion decision between two candidate skills. The host now
covers two parts that the playbook currently reimplements or denies: typed
Decision questions fit the judge (`score` with levels and criteria returns a
probability-weighted score), and `ctx.session.context` returns the transcript
that the playbook says does not exist, so the read set can be graded from
artifacts instead of self-report. The alternative that lost is "delete the
playbook and keep only the routing corpus": the corpus measures the whole
catalogue's descriptions, not one blinded A/B on a real task. The tradeoff
accepted is that candidate runs must be real sessions with IDs, and the judge
must be on another family. First build is the redesigned Phase E/F on one
candidate pair; it is measured by (a) the live loopback test going green, (b)
whether transcript-derived read sets separate the two arms, and (c) agreement
between the Decision judge's ordering and a human label. Current state: the
playbook costs 1,203 tokens, has 3 corpus rows won 3/3 by bm25-desc, and the
harness suite is 225 pass / 1 fail (loopback registration). The 96-file harness
is not counted in that 1,203.

### 6. Fit

The current shape does not match this sketch. Phase F is built on a false
premise ("there is no transcript store here"), and Phase E uses free-form judging
where the host now offers typed `score` questions. The change is confined to the
playbook body plus a small transcript-extraction helper; the routing corpus and
the `eval/` scoring code stay. The live loopback failure must be fixed before the
redesign is measured, because it is the only check that proves the harness still
registers with the host.
