# Ripwire

## What this skill is

A leaf of Spectre mode, and the only one that names a tool. One rule: **a
principle whose test can be run should not be asserted.**

Every leaf in this set states a test. Some of those tests have a command that
answers them. When one does, run it, because the answer is a fact and the
assertion is a hypothesis. This skill is the map from principle to command.

It also states the other half, which is the half that keeps the map honest: where
ripwire is wrong, what its silence means, and which moments belong to one of the
sixteen moment-skills ripwire installs rather than to a verb you run by hand.

## The rule

Name the principle. Name the test it states. Name the verb that answers the test.
Run it. Report what it said.

```text
principle-verification: its test is "which claim no longer holds"
verb: ripwire --doc-drift
result: two anchors in README.md no longer resolve
```

Write the leaf name and the verb down, because a step you cannot fail is a step
nobody runs. If no verb answers the test, write `no instrument` and say what
stands in for it. That is a complete answer, and it is more useful than a
principle quoted at something it was never about.

## The search moment

For a code search, call `spectre_search`. It runs ripwire's answer-first `--for`
(a first page capped at 7,000 B for a lookup or 10,000 B for an exploratory
question, with `next=` for the rest, inline key bodies, `<act read="path:l-e,..."/>`
for parallel ranged Reads). Ripwire routes the question itself: "where is `X`
defined" to `--defs`, a quoted text to `--grep`, who-calls and what-breaks to the
call graph, and dead-code to its own verb. A one-symbol question can come back
tiny, and an exact answer says `stop=` and drops what reads as "keep looking". `spectre_search` also
runs `--grep`, `--regex`, `--expand`, `--impact`, `--uses`, `--around`, `--at` or `--batch` directly, and deduplicates repeated
legends per session with `--legend-seen`. Pass `queries` with up to 8 `{ verb, arg }` lookups to run one `--batch` call, and each lookup reports its own `ok` or `err`. Pass `impact`, `uses`, `around` or `at` to run a graph verb. These keys ask what a symbol breaks, every reference, the ego graph, or the definitions at a file line. Ripwire serves a long `--expand` body
as a window: `next=` serves the rest and `full_next=` the whole body. Pass `page` to
continue a paged task answer, or `name@lang` to order multi-language results. For
plain text, logs, docs prose, fixtures and lock files, call `ripgrep`.
`spectre_search` answers a code-shaped `ripgrep` call once, and the result says
so. Rule 4 allows a second `ripgrep` for the same pattern, and `literal: true`
always stays on `ripgrep`.

## The map

Keyed on the test, not the name. The test is the falsifiable half. The map is
checked against ripwire 0.7.2, and an older install fails
`test/skills/ripwire-map.test.ts`.

| Leaf | Its test | The verb that answers it |
| ---- | -------- | ------------------------ |
| `principle-laziness-protocol` | where does X come from, what can change it, and what would a deletion have avoided | `--callers` `--uses` `--context-ratio` `--nonlocal-state` `--map-diff` `--clones`, `--for=TASK` for the ranked set a reader would have to read, and `--graph-query=EXPR` for the question those seven cannot phrase, which filters a node set by kind, complexity or fan-in and then walks it. When the name itself is ambiguous, `--defs=NAME` prints the `sel=` spelling every symbol verb accepts, so the next call does not guess. |
| `principle-verification` | which claim no longer holds | `--doc-drift` `--mentions` `--test-gate`, and `--verify=contains(FILE,"LITERAL")` for the single anchor you are holding rather than the whole corpus. That FILE is a substring over the indexed tree, so it finds a file this repository indexes and nothing else, and a literal cannot hold a `"`. A markdown link to a heading is an edge now, so `--doc-drift` checks a claim about a section and not only about a file. |
| `principle-evidence` | can this check fail, and has it ever | `--verify=CLAIM` asks the question and returns confirmed, refuted or not-established, over a closed claim language: `calls`, `uses`, `unused`, `contains`, `defines`, `reaches`. A refuted verdict is the proof the check can fail, so this is the row's own test turned into a command. `--seams` gives the complement, which is the edge no test reaches, and `--exercises=FILE` says what one test covers. `--path=A,B` answers a reachability claim with its gaps named: where the graph holds no edge it says where the search stopped. Whether the instrument itself is right is a person. |
| `principle-make-states-unrepresentable` | can I write a comment saying when this combination of fields is valid | `--seams` names the untested shapes, and the typecheck is the oracle. Whether a sum should have been a union, or whether a struct admits a state nobody can name, is a person reading the type. `--clones` catches the two hand-written copies of one shape. |
| `principle-boundary-discipline` | where did this value enter, and which checks sit below that point | `--uses` `--callers`, `--impact=TYPE` for the symbols that name a type in a type position, `--impact=FILE` for a file's importers with `importers_capped=` when the list is cut, `--uses`' `role=` (including read, write and import) and `--slice=SYM[:VAR]` for where a stored value goes. `--impact` states how far it provably covers in `covered_d=` and `stop=`. `--arch=FILE` enforces layering rules from a rules file and exits 2 on a violation, which is the difference between a boundary rule and a paragraph about one. |
| `principle-hygiene` | what does nothing reach | `--safe-delete=SYM` answers it in one call: callers, blast radius, uses, test coverage, a `risk=` and a `dead_code_candidate=`, plus the one pasteable follow-up in `next=`. A `risk=` of `hedged` is what a method a constructed name could reach reads; its `<pd>` rows name the name-template lookups, or `<pdw>` when the template is too wide to list candidates. `--dead-code` (with `=DIR` to scope the scan) `--clones` `--lint` name each family separately. |
| `principle-migrate-callers-then-delete-legacy-apis` | does any caller still reach the old path | `--defs=NAME` to pin which definition a name binds; each row carries its signature in `sig=`. Then `--callers` `--whereis`. A caller block graded `set="exact"` is every caller and says `stop=`; a floor names `why=`, and `unproven=` when calls were unproven. A cut block names its next page in `next=` or `next_offset=`, so the follow-up starts where the page stopped. |
| `principle-test-behavior-not-implementation` | would this test pass if every import returned undefined | `--test-gate` names the tests; the mutation itself has no verb here. `--seams` gives the complement, which is the test that should exist and does not. |
| `principle-test-for-truth` | which defect does this test catch, and what does it cost to keep it | `--exercises=FILE` says what one test file reaches, and `--safe-delete=SYM` says what reaches the code when it goes, which is how you price the test that guards it. `--test-gate` names the tests a change has to run and the untested blast radius it leaves. The mutation, the triage order, the floor and the judgement about a low-probability scenario have no verb here. |
| `principle-outcome-oriented-execution` | is the named end reached, and did a check at the boundary | none. Whether a declared end was reached is a fact about a plan and a diff, not about a graph. The reachability half has an instrument: `--callers` on what the end says should be gone, and `--test-gate` for the check the boundary was supposed to run. On a dirty tree `--quality-delta` opens with a `<verdict>` (`block`, `warn` or `pass`), which says whether the change is done as far as the call graph and test gate see. Whether the plan still means anything is a person reading it. |
| `principle-make-operations-idempotent` | does the second run converge to the same end state | none. Convergence is a property of a run, not of a graph. The reachability half has a floor with `--exercises=FILE`; whether the second run agrees with the first has no oracle here. The check is running the thing twice, and crashing it on purpose. |
| `code-hygiene` | does the comment say what the name does not | `--comment-coherence` |
| `principle-guard-the-context-window` | what did this cost | `--token-budget` and `--pack-task`, whose answer states `est_tokens=` against `budget_tokens=`. `--pack-top-n` is the detail ladder's body packer, not a budget alias: it prints the top N symbols' bodies. `--recall=TASK` is the doc side and serves six documents by default, so `--top-k=8` restores the old eight. On `--for` an explicit `--token-budget` is a soft target, not a cut: every row it drops stays reachable through `next=`. `--partition=N` carves the same task into N minimally-overlapping slices for N agents; read `overlap_max` before trusting them. Before a third worker spawn, call `tools.spectre.ripwire({ action: "pack", task, partition })` in `execute`; it runs the same pack and credits an observed exit 0 packet, and the shell form alone no longer clears the fan-out report. `--pr-context` returns a diff's per-file callers, blast radius, tests and owners in one answer, and `--plan-lanes` plans parallel lanes before fan-out, so the model does not read every file or spawn colliding workers. |
| `grammar` | does the sentence name one actor, and is this the plainest word | `tools.spectre.prose` on the body: semicolon, phrasal verb, nominalization, marketing adjective, long sentence, passive voice. Four are hard and two advisory, so a clean run is not a clean sentence. The present perfect is advisory because it can carry a hedge the simple past cannot. Whether a sentence lands, whether a word sounds bigger than the fact, and whether a heading says what is under it are a person reading the page. |
| `model-router` | none | none. `tools.spectre.routing` validates the allowlist, its priority and the crosscheck list, and returns both orders. |
| `principle-attack-the-premise` | do not start the next fix before the premise is written down and the failures counted | none. The count spans sessions and no verb reads it. What a verb does give is the premise's blast radius: `--callers` on the symbol every failed fix touched, which is how you notice the fixes were all in one place. |
| `principle-build-the-lever` | did the diff contain the codemod, script, generator, or delegate the work needed | none. Whether a lever was built is a fact about a diff, not a graph. `--map-diff` names the files the change spread across, and `--cochange --cochange-groups` names the file to fix when a group of them has always moved together. A floor, not the test. |
| `principle-encode-lessons-in-structure` | is the recurring instruction a rule, a check, or a script now | `--lint` for the rule that now exists, `--lint-catalog` for the 39 built-in ones readable with no corpus at all, and `--lint-rules=DIR` for this repository's own rules as files. `--clones` catches the second hand-written copy of the prose a rule replaced. Two of those are gates rather than reports: `--arch=FILE --baseline` accepts current debt and then fails on new crossings, and `--doc-drift --gateability` turns "CI stays non-gating" into a list that can be finished. Whether the lesson was worth encoding is a person. |
| `principle-exhaust-the-design-space` | were two or three competitors built and compared on the same evidence | `--dmm=A..B` scores any two refs as one number in [0,1], split per property, which is what makes two prototypes comparable on one scalar instead of two readings. `available="0"` answers UNAVAILABLE and must not be read as 1.000 or 0.000. Whether the space was wide enough is still a person. |
| `principle-experience-first` | none | none. Delight is a person judging the result and there is nothing to count. The line it draws is against shipping more, which is `principle-laziness-protocol`'s question rather than an instrument. |
| `principle-fix-root-causes` | did the fix land at the cause, or is it a guard | `--callers` and `--whereis` to walk from the symptom to the cause, and `--path=SYMPTOM,CAUSE` for the near-miss the graph does not hold. Whether a guard is a guard or the cause wearing a disguise is a person reading it. |
| `principle-foundational-thinking` | does every subsequent phase benefit from this existing | none. It is a claim about the future made before the future exists, so no verb has a phase to read. The scaffold it produced is judged afterwards by every other leaf. |
| `principle-minimize-reader-load` | can a new reader answer where does X come from and what can change X in under thirty seconds | `--context-ratio` and `--nonlocal-state`, the two verbs `principle-laziness-protocol` also claims. Shared rather than duplicated; this leaf is the narrower claim, the two axes named as axes. |
| `principle-model-the-domain` | does a new feature grow the if/else chain by one branch | `--clones` for the same domain rule hand-written in two places. Which structure a domain wants is a person reading it, and `principle-make-states-unrepresentable` owns the shape half. |
| `principle-never-block-on-the-human` | is the next action reversible | none. Reversibility is a property of the blast radius, which `--safe-delete=SYM` bounds better than `--callers` alone: it reports the radius, how much of it a test reaches, and a `risk=`, and none of those decide it. The judgement to proceed is a person. |
| `principle-progressive-disclosure` | can a reader act on the first layer without opening the next link, and does its label say what is there | none. Whether a layer answers the reader is a judgement about that reader. `--doc-drift` catches the broken-link floor, where a path down leads nowhere, and it does not judge the layer split. Whether the first screen answers the arriving question is a person reading it. |
| `principle-prove-it-works` | was the real artifact checked, or something standing in for it | `--test-gate` names the tests that would have to run and `--seams` names the untested edges where a proxy gets substituted. Whether the check touched the real thing is a person. |
| `principle-redesign-from-first-principles` | if we were writing this from scratch with this requirement, what would we build | none. The counterfactual is a design nobody wrote, so there is nothing to point a verb at. `--clones` catches the bolted-on special case once it exists. |
| `principle-separate-before-serializing-shared-state` | is there more than one writer, and is the second one structural | `--nonlocal-state` for the mutable state a symbol can reach. Whether serializing it is a real invariant or a missing split is a person. |
| `principle-sequence-verifiable-units` | does each unit end at a check that actually ran | `--test-gate` names the tests a boundary should have run and the change-graded set it reaches. Whether the unit was small enough to bracket is a person. |
| `principle-subtract-before-you-add` | what would a deletion have avoided | `--dead-code` and `--clones`, the floor `principle-laziness-protocol` also claims. This leaf is the narrower one: the deletion happens before the addition is designed. |
| `principle-type-system-discipline` | can I write a comment saying when this combination of fields is valid | the typecheck is the oracle and `--seams` names the untested shapes. Which flag to turn on, or whether a sum should have been a union, is a person reading the config. `principle-make-states-unrepresentable` owns the language-agnostic claim. |
| `look-first` | which file do I open first in code I have not read | `--rank-by=churn` names the files by how much they move, and the top of the ranking is the first file to open. `--rank-by=churn-decay` weights recent changes more, for the question of what is moving now. `--tree` orients file by file with each file's top symbols, `--report` gives the architecture summary of modules, god-files and cycles, and `--zoom`, `--communities` and `--mermaid` show the module hierarchy, clusters and dependency diagram. A hot file can be rename churn and a cold file can hold the invariant, so the ranking is a place to start and not an oracle: open the file and read it before asserting anything. |

Two rows worth reading twice, because they are the strongest instruments in the
set and neither is obvious from its name:

- **`--context-ratio` is reader load, measured.** It reports, per symbol, how
  much a reader must know that is not in front of them: the in-corpus
  definitions the symbol's references resolve to, and the share defined outside
  its own file. As an edge count and as `read_ratio=`, weighted by the tokens a
  reader actually has to read. This is the two axes of
  `principle-laziness-protocol` as numbers, which is what makes that
  principle's test answerable instead of a judgement.
- **`--nonlocal-state` is the state axis alone.** Per function, the non-local
  mutable state it can reach, most writes first. A function whose `writes=` list
  is long is a function the reader must hold state for.

## Two ways in

The direct `spectre_search` tool is the front door because the Code Mode catalog renders MCP namespaces behind `execute`. Before landing code edits, call `tools.spectre.ripwire` in `execute` to run `--quality-delta --scope` (16 kinds, including `tangle`, `coupling`, `super-linear` and `perf-shape`) and `--test-gate --json`. A dirty-tree answer opens with a `<verdict>` row (`block`, `warn` or `pass`). Pass `range` to check `--quality-delta=<range>`. Pass `action: "pack"` with `task` and `partition` (2 to 16) before a third worker spawn. Pass `action: "report"` to audit session usage. Pass `action: "review"` with `verb` `pr-context`, `merge-scout` or `plan-lanes`. Those run `--pr-context`, `--merge-scout` or `--plan-lanes`. `pr-context` takes an optional `base`, `merge-scout` needs `refs`, and `plan-lanes` needs `lanes` 2 to 16 plus `task`. Pass `action: "map"` with `verb` `report`, `mermaid`, `communities`, `zoom`, `owners` or `tree`. Those run `--report`, `--mermaid`, `--communities`, `--zoom`, `--owners` or `--tree`. `zoom` takes an optional `depth`, and `owners` an optional `symbol`. All nine view flags are taught only: no hook or rule injects them, and a review or map call writes no usage row. The `ripgrep` tool is the renamed built-in `grep` tool which already runs ripgrep. After a code `edit`, the after hook runs `--at` and then `--edit-check=<path>:<sym>` and appends one receipt line only when a contract changes, never refusing.

**The MCP server**, as `tools.ripwire.*`. Thirty-three tools: seventeen read,
thirteen reflex and three edit verbs, with lazy handles. `batch` runs sixteen read
sub-queries in one turn and `explore` is one-call orientation with bodies
attached. Prefer it when the
session configures it, because it ranks and it batches with `--mcp-legend=session`
by default. The server takes `--mcp-tools=core|no-edit|full`, and `no-edit`
hides the three edit verbs, which is what `ripwire wrap claude` registers.
`memory_recall` serves six documents by default, down from eight.

**The CLI**, as `ripwire <dir> --flag`. Same engine, and `--test-gate` and
`--defs` live only here, so the exit-code gate that `ripwire-quality-bar` pairs
with `--quality-delta` is a shell command. Two more live only here: the `--for`
body fold (`--bodies=inline|pointer`, `--rows=lines|elements`, `--no-verb-route`),
which the MCP `for` does not serve, and `--quality-delta=A..B` with
the `--quality-kinds` replay. The MCP `for` is signatures-only (`bundle="sigs"`),
so call `fetch_body` when you need a body. Use the CLI when you need a script,
an exit code, `--deadline-ms` prompt hooks, or one of those.

A `--quality-delta=A..B` answer that ran out of memory is a partial answer and
not a pass: it exits 2 when a kind that ran gates, 6 otherwise, and 5 when even
the changed files did not fit.

Both answer from the same index, so a verb is not a second opinion on the other
one. If they disagree, the index moved between the calls.

## Where ripwire is wrong

The instrument is not the principle, and a map that only says "run this" teaches
deference to a tool, which is the failure `principle-evidence` exists to prevent.
What it will not tell you.

**Zero means none found, not none exists, unless the answer grades itself exact.**
A count is a floor by default. The index skips files it cannot parse and files
above a size limit, and an unresolved call in a language the parser reads
partially is a missing edge, not an absent call. Run `--skipped` to get the list
of what was dropped. A verb that returns nothing has told you the index does not
know, which is a different sentence from "it is not there". `--callers`,
`--defs`, `--grep` and the callers and definitions blocks of `--for` grade
themselves: `set="exact"` means the block is every site in the indexed tree and
the root says `stop=`. `set="floor" why=` names what withheld it, and `unproven=` counts the calls left unproven. Read
the grade before you read the count. `--impact` says how far it provably covers
in `covered_d=` and `stop=`. The graph verbs also publish three gauges beside
the count, so a floor can be read rather than assumed: `graph_ambiguous=` is the
calls split over several definitions, `graph_unresolved=` the ones with in-tree
evidence and no edge, and `graph_unindexed=` the files no grammar could read.
Measured with `--seams` on this repository at 0.7.2 they read 46, 1977 and 32. The
gauge is per-verb rather than per-tree, because each verb resolves the edges it
needs: `--safe-delete` reports its own `graph_unresolved=` here, not the seams
verb's. The three move with the tree, so read the gauge on the verb you ran
rather than this sentence's numbers.

**The index is a snapshot.** It is built at a point in time. After you edit, a
call from the server may still describe the code before your change. The server
also ships three edit verbs (`insert_before_symbol`, `insert_after_symbol`,
`replace_symbol_body`), so a session can change the code and keep asking the old
graph. Re-index, or read the file. Give the lean verbs (map, callers, impact)
and the rich verbs (quality family) separate `--cache` files, because each
refuses a file the other class wrote and re-parses, so one shared path silently
costs the warm run.

**A stale binary is the first false result to rule out.** `--doctor` checks the
binary on `PATH` against the one you invoked, the grammar tags, the cache
directory and the index identity. A `binary-path` row with `ok="0"` and
`hint="STALE: …"` means every answer came from a build you did not mean to run.
Run it before you doubt a verb.

**A hedge is not an edge.** The index names what it declined to bind, and a name is
not a proof. A call the resolver could not bind is a `<dc>` row, a candidate set
rather than a call, and `--impact` prints the `<dc>` rows of the calls it
counted and declined. A `--path` answer with no edge carries `gaps=` and a
`<near_sink>`, and both are hedges: `reachable=` and `hops=` stay 0 and no count
includes them. An edge matched by name alone
carries `via="name"`, one the resolver split carries `prov="split"`.
`--safe-delete` reads `risk="hedged"` for a method a constructed name could
reach, with `<pd>` rows naming the name-template lookups or `<pdw>` when the
template is too wide. A hedge is where the index stopped, not the edge it did
not find.

**An unknown coupling is not a zero.** `--deps` and `--arch` name
`no_file_edges=` and mask the files when the language's imports are not resolved
(Go, Java, Kotlin, C#, PHP, Swift, Dart, GDScript, Clojure). `--cochange` prints
the same note for Go and Java, and `--impact` prints it when the symbol's file is
in one of those languages. A zero over such a tree is unknown, not clean.
`--export=cc.json` omits the fan-in and fan-out rather than writing 0.

**The head of a `--for` answer is breadth, not score.** The first eight rows
take one row per distinct file, so rank 1 to 8 is a tour of eight files and not
the ranking. A tiny answer (`shape="tiny"`) is not a ranked head at all: it is a
named location with its definitions and edges, and `stop=` says the set is
exact. `<sigs files_first=N>` counts the rows that moved, and the body
fold and the compact `<hops>` keep score order. A file that scores highest can
sit at row 12. A prose question can also bring a `<doc_body>` row, which is the
doc's text under the same budget and not a symbol. The fold serves a body whole
or not at all: a class too big for
the budget comes as a `<slice>` of its constructor and the members the question
names, so a body in the answer is not the whole definition.

**A declaration file ranks below the implementation it ships with.** A `.d.ts` or
`.pyi` row is ranked lower when the package that holds it also ships the
implementation, so a ranked answer can leave a type declaration out on purpose.
A package that ships types only keeps its rank.

**Some lenses are disclosed approximations, and the help says which.**
`--biggest-first` runs one token-class table across every language.
`--readability` is its deprecated alias: 0.7.2 warns and still answers, but
`--help` no longer lists it, so use `--biggest-first`.
`--metrics` states in its own text that coupling is the validated
signal and complexity is a size-correlated one, so treat a complexity number as a
size proxy and a coupling number as a finding. Where a flag publishes its own
error bar, read it before quoting the number.

**The literature ranks the metrics differently.** A model on relative churn
reached R² 0.811 against 0.052 for absolute churn, on one Microsoft product.
The studies that looked for complexity metrics found no set that carried across
projects. When the question is where the risk sits, rank by churn with
`--rank-by=churn`. `features/code-hardness.md` holds the sources.

**A quality family can be unavailable, and absence from the report is not health.**
`--quality-panel` joins six evidence families and names the ones it could not
measure, with a reason each. Measured here at 0.7.2: it reports
`unavailable="confusion,state"` and says why, because the `confusion` family is an
atom pack that reads C/C++/ObjC/CUDA paths only and the `state` family analyses
C++/ObjC only. This tree is TypeScript and indexed no such file, so four of six
families were live. A preset that cut at two families would have ranked on two.
Read `unavailable=` before quoting `ranked=`.

**`--help-task` abstains more often than its description suggests.** It is the one
flag whose job is to name the verb for a task, and it answers
`status="abstain" confidence="none"`. Measured here at 0.7.2: it abstained on
"which ripwire command answers can I delete this symbol" and on "is it safe to
delete ledger", both with `resolved_symbols="0"`, so naming an indexed
symbol did not buy a recommendation. Ask it, and treat an abstention as the
answer it is. This map is the fallback for the questions it declines.

**`--dead-code` has a known false-positive class.** A symbol registered by a
self-registering test or benchmark macro (doctest, gtest, Catch2, Google
Benchmark) has no caller a name-based call graph can see, so every one of them
would be reported. The flag exempts those four frameworks, and `.ripwire_config`
extends the list. A dead-code hit in a test-heavy tree is worth one look before
you delete anything.

**A path in a doc is not always a claim about this repo.** Measured here at
0.7.2: `ripwire . --doc-drift` on this repository reports 679 failed anchors
in 65 of 489 scanned markdown documents, and most name a path or symbol that is not this
repo's. `features/model-routing.md` carries 23 of them, and it cites
`packages/core/src/tool/plugin/subagent.ts` at several rows of its table, which
are OpenCode's source paths and not this repo's. Among them,
`noImplicitOverride` and `exactOptionalPropertyTypes` name a symbol this repo
does not define (a TypeScript compiler option each).
`communication/SKILL.md` quotes two paths that are examples inside a prose rule
(`src/auth.ts:42` and `auth.spec.ts:42`), and this file quotes both to show the
class, so it keeps reporting two of its own. The verb reads a path in
backticks and looks for it here, so a doc quoting another project, or showing a
path inside an example, comes back as rot. Open a hit before you act on it.
`--with-history` separates the other false class, a name this repo never had,
from one that was deleted.

## Hand off to the moment-skills

Ripwire installs sixteen skills of its own into `~/.local/share/ripwire/skills/`,
one per moment, and they carry the long form of what this table summarises. The
moment → skill map is `ripwire-router`'s job and it keeps itself current, so when a
moment is one of those, load it from there rather than reading a second copy of
that routing here. Three of the sixteen are worth naming from this side:

- `ripwire-quality-bar` owns the moment you think you are done, and it is what
  `--quality-delta` exists for.
- `ripwire-change-check` owns merge safety, and it is what the CLI-only
  `--test-gate` and the MCP-exposed `--edit-check` exist for.
- `ripwire-mcp` holds the server's own wiring, including staleness and rebuild
  behaviour, and is worth reading once if you use the server heavily.

A seventeenth skill ships in the same tree, `ripwire-opt-remarks`, and a plain
install skips it: it is about compiling ripwire itself, so it says nothing about
running it.

Nothing above is a substitute for the row it replaces. This file maps a
**principle's test to a verb**; `ripwire-router` maps a **moment to a skill**. The
two answer different questions, and a verb is the cheaper answer when the question
you have is which measurement would settle a claim you are holding.

## What this skill is not

- **Not a substitute for the leaf.** It routes to the verb. The judgement about
  what the number means belongs to the principle, and a number with no principle
  attached is a fact nobody acted on.
- **Not a claim that the tools are accurate.** Every row here is a place to
  measure, and the section above is the list of ways the measurement misleads.
- **Not a reason to run ripwire on everything.** The map has thirty-three rows.
  Ten of them answer `none`, and twenty-three name a verb. Running a verb because
  it exists is the same as asserting a principle because it sounds right.
- **Not portable to a machine without ripwire.** This skill names a tool on
  purpose, which the principles themselves are written not to do, because naming
  the instrument is this skill's entire content. If ripwire is not installed,
  every principle still stands and this file is the only thing that stops
  applying.
