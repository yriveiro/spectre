# Two ways in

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
