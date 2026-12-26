# The search moment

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
