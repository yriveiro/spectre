# Canvas

A canvas is an OpenCode artifact, not a file. Publishing returns an `art_` id
and a relative URL. Update that id to revise in place. Nothing opens a page, and
there is no list. Report the id and relative URL, never claim the page opened.

For a pull request walkthrough, load `pr-canvas`. For choosing marks, load
`diagram`.

## Pick a content kind

| Kind | Use it when | Stored in state |
| --- | --- | --- |
| `report` | Prose with Mermaid figures: audit, findings, analysis | yes |
| `diagram` | One Mermaid figure and its one-sentence takeaway | yes |
| `board` | Typed KPI/chart/table/diagram/code/callout/evidence workspace | yes |
| `layout` | A typed page in one of seven built-in layouts | yes |
| `pr` | A PR review bound to `diff` evidence | yes |
| `page` | Genuine custom HTML/CSS/JS. Last resort | yes |
| `brain` | Project memory inspector from `.spectre/brain/` | no |
| `session` | Session DAG from the active and child sessions | no |
| `nocturna` | Rolling telemetry dashboard. Resolves to a stored `board` | stored as board |

Never write HTML, CSS, class names, or script for `report`, `diagram`, `board`,
`layout`, or `pr`. Code owns shell, tokens, charts, tables, highlighting, Pele
figures, and the artifact call. Never invent a token, raw color, or external
script.

## Actions

### `diff`

```ts
await tools.spectre.canvas({
  action: "diff",
  target: { kind: "pull-request", number: 142 },
});
```

`target` is one explicit union: `{ kind: "pull-request", number }`,
`{ kind: "url", url: "https://github.com/OWNER/REPO/pull/142" }`, or
`{ kind: "local", base: "main", head: "feature/retry" }`. Nothing is inferred
from the branch. The answer is `{ status: "read", token, subject, totals,
cross, files, warnings }`. `files[].rows` paths are the complete changed-path
inventory. `diff` works with artifacts off.

### `publish` and `update`

```ts
await tools.spectre.canvas({
  action: "publish",
  content: { kind: "report", title: "Checkout latency", markdown: "## Finding\n\n..." },
});
```

`update` takes `{ action: "update", id, content }`. Brain and session update
only local artifacts. Nocturna update recollects.

### `patch`

```ts
await tools.spectre.canvas({
  action: "patch",
  id: "art_...",
  patch: {
    kind: "report",
    ops: [
      { op: "set-title", title: "Checkout latency (revised)" },
      { op: "replace-section", heading: "Finding", markdown: "Updated finding." },
    ],
  },
});
```

The plan `kind` must match the stored document kind. Impossible ops do not
decode. Legal ops:

| Kind | Ops |
| --- | --- |
| `report` | `set-title`, `replace-section`, `append-markdown` |
| `diagram` | `set-title`, `set-diagram` |
| `board` | `set-title`, `set-summary`, `upsert-board-section`, `remove-board-section` |
| `pr` | `set-summary`, `upsert-point`, `remove-point`, `upsert-group` |
| `page`, `layout` | `set-title` |

State lives in `.spectre-canvas.json` (versioned envelope). Legacy bare state
still decodes into the current schema, and a legacy board section `id` does not
carry over as `key`. Prefer `patch` for a single section, point, group, title, or
summary. Use `update` for full replacement.

### Refusals

A refusal is `{ status: "refused", problem, diagnostics }` where
`diagnostics[]` carries `{ code, message, at?, repair? }` and `problem` is the
first diagnostic's sentence. Read `problem`, then follow `diagnostics[].repair`
instead of guessing a replacement path, line, or heading.

## Content contracts

- **`report`**: `{ kind: "report", title, markdown }`. Markdown is rendered by
  the host renderer. A ```` ```mermaid ```` fence becomes a static Pele SVG
  figure with fullscreen, zoom/pan, copy-source, and SVG download controls.
- **`diagram`**: `{ kind: "diagram", title, takeaway, mermaid, caption? }`.
- **`board`**: `{ kind: "board", title, summary?, sections }`. Section kinds:
  `kpi`, `chart` (bar/horizontal-bar/line), `table`, `diagram`, `code`,
  `callout`, `evidence`. Optional `key` must be a slug and unique in the
  board. Code/callout `at: { path, line?, symbol? }` citations are checked
  against the project. Evidence `source` is one of `{ kind: "brain" }`,
  `{ kind: "goal" }`, or `{ kind: "ripwire", report: "hotspots" | "impact" | "delta", target?, limit? }`
  (`target` required for `impact`). Empty sections, items, columns, or data
  are refused.
- **`layout`**: `{ kind: "layout", layout, title, lead?, meta?, blocks }`.
  `layout` is `map`, `explainer`, `comparison`, `pr-story`, `plan`,
  `dashboard`, or `runbook`. `meta` items are `{ label, value }`. Blocks are a
  tagged union per layout. The tool schema lists every block arm and field.
  Shared blocks: `prose`, `panel`, `table`, `checks`, `timeline`, `sources`,
  `metrics`, `chart`, `diff`. Layout additions: `comparison` (`options`,
  `matrix`), `explainer` (`scope`), `plan` (`gantt`, `phases`,
  `measure-table`, `gate`), `dashboard` (`kpis`, `line-chart`, `health`,
  `dash-table`, `recent`, `capacity`, `alerts`), `pr-story` (`steps`,
  `check-facts`, `annotations`), `runbook` (`triggers`, `facts`, `rollback`,
  `verify-table`, `escalation`, `tickets`), `map` (`map`). A block from another
  layout is refused at decode. Code renders all markup and inlines the kit.
- **`pr`**: `{ kind: "pr", token, review }` where `review` is
  `{ summary, groups, points, unknowns? }`. Follows `pr-canvas`.
- **`page`**: `{ kind: "page", title, html }`, one complete HTML document. It
  is the only kind where you write HTML/CSS/JS. Reference `vendor/d3.min.js`
  to get the installed d3 bundle attached. Link `vendor/spectre-*.css` only
  for backwards-compatible custom pages. Prefer typed kinds first.
- **Recipes**: `{ kind: "brain", focus? }`, `{ kind: "session", sessionID?, includeChildren? }`,
  `{ kind: "nocturna", days?, limit?, includeAnalyzed? }`.

## Design system and validation

Structured kinds render through one shared shell: light, dark, and print token
sets, WCAG AA contrast, one font voice, a 10px legibility floor, unique ids,
labeled controls, and linked RFC mentions. A design violation or unsafe link
refuses publish. `page` keeps the same design advisories, dead anchors, and
remote loads as warnings (unsafe links and missing local assets still refuse).

Every RFC mention links to `https://www.rfc-editor.org/rfc/rfc<N>.html`.
Markdown, table/callout text, and layout prose fields link bare `RFC NNNN`
mentions automatically. In a Mermaid label write the link yourself or place it
in the caption/takeaway.

## Sandbox and flag

Generated pages load no external script and no network resource by default. A
custom `page` external load is a visible warning. No `localStorage`, cookies,
fetch, or popups. With `experimental.artifacts` off, `diff` still works and
publish/update refuse naming `experimental.artifacts` or
`OPENCODE_FLAGS=artifacts`. Report that refusal, never fall back to a file.
