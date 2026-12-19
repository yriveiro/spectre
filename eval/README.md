# `eval/`

Measures how a request gets routed to a skill. BM25 over the same descriptions is
in the table beside the models, so a lexical arm and a model arm can be read
against each other on one corpus.

This is a first-class citizen and not a test helper. The port depends on it, and
the authoring rules in `skills/definitions/playbook-authoring-a-skill/SKILL.md`
send their routing measurements here. It is not in the published package:
`package.json`'s `files` allowlist excludes it, which `npm pack --dry-run` confirms.

## Running it

```sh
bun run eval                     # the pinned model and its variants, all rows
bun run eval -- --held-out       # only the rows that predate current work
bun run eval -- --blind          # the fresh rows no description has seen
bun run eval -- --model=opencode/mimo-v2.6-flash-free
bun run eval -- --no-ripwire     # skip the lexical arms
bun run eval:resume              # the resume contract, Docker and a scripted model
bun run eval:resume -- --live --scenario=correction
```

To keep a run and diff the next one against it:

```sh
SPECTRE_EVAL_BASELINE=eval/baseline.json bun run eval -- --held-out
```

The second run prints a signed change per arm and lists every row whose answer
changed. A leaf that gains four rows and loses four is not progress, and the
aggregate hides that, which is why `flips` is separate from the score.

`SPECTRE_EVAL_CONCURRENCY` sets the in-flight requests per model, default 6.
`SPECTRE_EVAL_LIVE_PORT` sets the live server port, default 0 (an ephemeral port).
`SPECTRE_EVAL_DELAY` sets the gap between requests in milliseconds, default 0,
and `SPECTRE_EVAL_ABORT_AFTER` sets how many identical failures halt a model,
default 3.
`SPECTRE_EVAL_MODELS`, `SPECTRE_EVAL_VARIANT`, and `SPECTRE_EVAL_SKIP` override
the pinned model, pin one variant, or drop one by name.

## The layout

| File | Holds |
| --- | --- |
| `fixture.ts` | The corpus: prompt, permitted labels, provenance, and the three slices |
| `mirror.ts` | Writes descriptions to a directory ripwire can index |
| `opencode.ts` | Connects `@opencode/client` and assembles transcripts |
| `boot.ts` | Starts `opencode serve`, reads the registration line |
| `catalogue.ts` | Checks our skills against what OpenCode says it registered |
| `observe.ts` | Extracts the decision: the activation, the tool call, or the prose |
| `score.ts` | Pure scoring and the table |
| `record.ts` | Pure snapshot, delta, and flip detection |
| `progress.ts` | The display |
| `reporter.ts` | The two files a background run writes |
| `models.ts` | Which models run, and the variants they carry |
| `guard.ts` | Stops a run whose failures are systemic rather than routing |
| `run.ts` | The orchestrator |
| `resume/` | The resume contract: Docker and a scripted model by default, a host live mode, scenario fixtures and normalized goldens |

`score.ts`, `record.ts`, `observe.ts`, `progress.ts`, `models.ts`, `guard.ts`,
`reporter.ts`, `boot.ts`, and `catalogue.ts` are pure or near-pure and have unit
tests beside them. A harness whose scoring is untested is the failure
`principle-evidence` names, so the scoring is the part covered first.

## The routing harness

`eval/routing/` measures the other decision: which **profile** a task belongs
to, where the skill harness measures which **skill** answers. The corpus is
fifty blind rows, six for each of the seven profiles and eight negative rows
that fit none of them, written by two writers on two model families from the
taxonomy alone. None of the rows shares a four-word run with a `match` line,
which `eval/routing/tests/` holds them to.

```sh
bun run eval:routing -- --blind          # the blind slice only
bun run eval:routing -- --tuned          # the in-sample slice, empty today: refuses
bun run eval:routing -- --rows=12        # a head of the corpus
bun run eval:routing -- --no-model       # drop the model arms, not the judge
```

The default is `opencode-go/muse-ember-1.1-free`, which
`eval/models.ts` pins, and the run sweeps that model's variants unless `--model`
overrides it. `--tuned` reads `eval/routing/fixture.ts`, where `tuned` is an empty
array: no in-sample row anchors the surface, so the blind slice is the measured
corpus. `--no-model` drops the model arms, and the `jev` arm still asks the judge
once per row when the config names a judge. The `tuned` slice is empty
(`eval/routing/fixture.ts:30`), so `--tuned` is a named refusal and never an arm
scored over zero rows.

Two arms, and the table prints the price of being wrong beside the hit rate,
because a hit rate without it hides the point of the measurement:

| Arm | What it is |
| --- | --- |
| `lex:match` | BM25 over the profiles' `match` lines |
| `model:*` | a model asked to name a profile, which is what a session does today |

A wrong profile is a task done on the wrong model, so it costs the price of the
profile that should have run. The unit is the catalogue's rate per million
tokens, and the prices come from the product's own resolver, so the corpus is
measured against the routing the tool actually does.

## The resume harness

`eval/resume/` measures a different decision: when a delegated result is wrong,
does the session continue the child that produced it, and when the work is a new
unit, does it start a new one? The default run boots the Docker image with a
scripted model, so it needs no credential and no spend. `--live` starts a host
server and spends a real model on the same fixtures. The fixture holds the
prompts and the script, the golden holds the normalized tool-call shape, and the
raw transcripts stay in `.runs/`. The full command set and the mount layout are
in `eval/resume/README.md`.

## Run retention

Raw run transcripts stay under `eval/**/.runs/` and git ignores them. A live run
can put prompts and tool output in them, so treat a stamp as sensitive until read.
`bun run eval:clean` is a dry run: it lists every stamp with its age and size and
removes nothing. `bun run eval:clean -- --apply` removes only stamps older than
14 days (`--days=N` overrides the threshold).

## The three slices

`fixture.ts` holds three slices and they answer different questions.

| slice | what it is | how to read it |
| ----- | ---------- | -------------- |
| `tuned` | the rows the descriptions answered to | in-sample, so a row that wins here proves little |
| `heldOut` | the rows that predate current work | frozen, and four of its rows have since drifted inside a description |
| `blind` | fresh rows, written blind and held once more to the four-word bar | the honest read, and a row here is read once |

A blind row may not share a four-word run with the description of the leaf it
names, and `eval/tests/fixture.test.ts` fails when one does. When a description
changes because of a blind row, that row moves into `tuned` and a fresh row
takes its place. `eval/writer.ts` wrote the current batch: a model that never
saw the descriptions, asked for one sentence per id and nothing more. The
descriptions' author wrote the previous batch, and its 72.7% read was
author-shaped — the same bar, but the moments came pre-idiomed. Blindness
at the bar, not the bar, is what makes a batch honest.

## Writing a fresh slice

`bun eval/writer.ts > eval/batch.json 2> writer.log`, coordinates and output on
stderr, the batch as JSON on stdout. The boot carries no plugin, so the writer
meets no description. The script checks the four-word bar before it accepts a
row, and `SPECTRE_WRITER_ONLY` pins ids for a re-ask. The script's guarantee
ends where review begins: it cannot judge whether a sentence fairly
instantiates the id, so the assembler keeps the rows whose label holds and
leaves the rest out rather than scoring a writer's invention.

## What is measured

The activation, not the prose. A model saying "I would load code-hygiene" stated
a preference. A model that loaded it did the thing OpenCode routes on. `observe.ts`
grades four kinds of evidence and the table prints one column each, as
`skill/tool/text/silent`:

| Column | What it saw |
| --- | --- |
| `skill` | An activation OpenCode recorded as its own message |
| `tool` | A `skill` tool call inside an assistant turn |
| `text` | Prose naming a catalogue id |
| `silent` | Nothing at all |

Blending those four into one column is what hides a model that states the right
answer without ever acting on it, so they stay apart.

Rows labelled `none` are real: a model that correctly loads nothing scores a hit,
and one that loads something scores a miss. An id the plugin does not register
is counted apart as `off-catalogue`, because reaching for a skill that is not
there is a different failure from choosing the wrong one of ours.

## Why it runs inside OpenCode

A direct provider call would be faster and would measure our reconstruction of
the skill catalogue rather than the catalogue. So the eval boots a real
`opencode serve` with this checkout as the plugin, and the model answers with the
same prompt it gets in production.

That has a cost, and the cost is the reason these were all measured rather than
assumed:

- **The catalogue is checked against the log, not the API.** `GET /api/skill`
  answers 200 with the global catalogue, grows for a few seconds, and then
  settles at a fraction of ours. The `Registered skills` log line carries all of
  them. The route is eventually consistent and partial, so trusting it raises a
  false alarm on every leaf. The session instruction entries are worse: they come back
  empty, so there is no `<available_skills>` block to read at all.
- **The project initialises lazily.** The first `/api/skill` or `/api/model`
  for a fresh server answers 200 with an empty array. Reading one call as the
  truth skips the whole sweep and says nothing about why.
- **The scratch directory and its config must exist before the spawn**, because
  the directory becomes the child's cwd and the plugin is loaded from there. And
  `OPENCODE_CONFIG_DIR` is deliberately not set, because it replaces the whole
  config directory, which is also where the provider credentials live.

## Reading the numbers

Scores are not comparable across corpora, and this number moves as the corpus
grows. The mirror holds our 83 bodies and ripwire's 17 skills, because the
model arm's catalogue holds both. At ripwire 0.6.8 the description arm reads
97.4% at rank one over the 156 judged rows of the `tuned` and `heldOut` slices,
with 0.946 separation — and 18.5%, 0.681, over the 27 judged rows of the
current `blind` slice, which a writer that never saw the descriptions wrote.
The previous blind batch read 72.7% at the same bar, and the difference is the
measurement the fresh batch exists for: author-shaped rows route, blind rows
do not. The model arms read 2 to 3 of the 32 blind rows at rank one, in line
with their 3-to-6-of-37 read on the author-written batch. The held-out slice
reads 0 to 3 of 31 in the same band, and the arms answer in prose there without
loading a skill: no held-out model arm loads one with the tool, and the names
they say nearly always belong to ripwire's rivals. Re-run the lexical
arm before quoting any of these, and say which corpus and which slice the
figure came from.

The two arms score over different denominators, and the table prints each one.
The lexical arms score the judged rows, the ones that name a leaf, because a
lexical matcher never answers `none` on a negative row. The model arms score
every row, because a model can answer `none` and a negative row asks for it.
Compare the two rates, not the two counts.

The held-out slice is the `heldOut` export in `fixture.ts`, not a set derived
from git. It used to be derived, by comparing prompts against
`git show HEAD:test/skills/fixture.ts`, and that was wrong twice over: it read a
path the working tree has since deleted, and it matched every row that predated
the current work, which is all 72 of them, so `--held-out` scored the whole
corpus. Naming the slice in `fixture.ts` puts the decision where a reader looks
for it and makes the count auditable. Rows written while testing a change are
dev data and their scores flatter the change, so they belong in `tuned`.
