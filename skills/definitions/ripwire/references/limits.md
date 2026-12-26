# Where ripwire is wrong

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
