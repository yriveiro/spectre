# Dashboard layout

A dashboard or service health page is a `page` canvas with the dashboard kit.
Link the stylesheet in the page head:

```html
<link rel="stylesheet" href="vendor/spectre-dashboard.css">
```

The canvas tool attaches the stylesheet. The kit carries the design tokens, the
semantic tone classes, the overview block, the KPI tiles, the 12-column panel
grid, the chart frame, the service health list, the data table, the recent
changes rail, the capacity meters, the alert list, the numbered source timeline,
and the commit link. Make the page content a direct child of
`.spectre-dashboard`.

## Overview first

Use this order inside `.spectre-dashboard`:

1. A `.summary-label` header with `.kicker-mark` and a word such as Overview. Put
   the conclusion in `.answer-lead`.
2. A `.decision-meta` block with four `.meta-item` entries. Each entry holds an
   uppercase `.meta-key` above a `.meta-value`. The kit draws a top rule above
   the block and a 4-column definition grid. Do not use chips for these fields.
3. A `.kpi-grid` of four `.kpi` tiles. Apply one tone class to each tile. Each
   tile holds:
   - A `.kpi-head` row with a `.kpi-label` and an inline `.spark` SVG carrying a
     `polyline`. Sparklines inherit the tile tone through CSS. Do not set a raw
     SVG color.
   - A `.kpi-value` number.
   - A `.kpi-delta` change line.
4. A `.grid` of `.panel` articles. Use a 12-column grid and a 7/5 split on every
   row: `.span-7` then `.span-5`. Keep the same column boundaries on every row.

## Panels

Use a `.panel` for each block. Each `.panel` has a `.panel-head` with a
`.panel-index` badge, a `.panel-title` header, and a `.panel-info` icon aligned
right. Put the panel explanation in `data-tip` and `aria-label` and show a `?` in
the icon. The kit draws a divider under every panel head.

## Chart panel

Put a chart in a `.chart-frame` with an `svg.chart`. The chart uses:

- `.chart-grid` lines.
- `.chart-target` for the dashed gate target.
- `.chart-marker` for a dashed time marker.
- `.chart-line` for the data line.
- `.chart-dot` for each data point.
- `.chart-text` for axis text.
- `.chart-label` for point labels.

Below the frame, add a `.chart-key` legend with `.key-line` and `.key-target`
entries. The line and dots inherit the panel tone.

## Service health panel

Put the services in a `.status-list` list. Each row holds:

- A `.status-dot` with `.is-good` or `.is-watch`.
- A `.status-name` service name.
- A `.status-metric` number.
- A `.status-label` with `.is-good` or `.is-watch`.

## Table panel

Wrap the table in a `.table-wrap` with a fixed-layout `table.dash-table`. Use a
`colgroup` with the five column classes in order: `.col-endpoint`, `.col-req`,
`.col-p99`, `.col-err`, and `.col-trend`. Trend cells use `.delta-good` or
`.delta-watch`.

## Recent changes panel

Show recent changes in a `.recent-rail` list. Each row holds a `.rail-time`
timestamp, a `.rail-dot` on the connecting rail, and a `.rail-copy` block with a
`strong` title and a `p` explanation. Link each PR reference inline with a
`.change-pr` anchor.

## Capacity panel

Put capacity meters in a `.capacity` block. Each meter is a `.meter-row` with:

- A `.meter-head` row holding a `.meter-label` and a `.meter-value`.
- A `.meter-track` with a `.meter-fill` inside. Set the width with `.meter-cpu`,
  `.meter-db`, or `.meter-queue`.

Add a `.meter-note` line below the meters.

## Active alerts panel

Put alerts in an `.alert-list` of `.alert-item` plain bordered cards. Do not add
an accent ribbon on the left. Add `.is-watch` or `.is-resolved` to the item.
Each item holds:

- An `.alert-dot` that carries the state color.
- An `.alert-title` line.
- An `.alert-meta` line.

## Sources

Sources is the single dedicated section for file references. Use a
`.panel.tone-source` with a `.numbered-list` of `.numbered-step` items. Each
item shows a title, the path in `code`, and a linked `.commit-link` anchor to
the code at that commit. Do not put inline source chips in any other block. All
file references live in Sources.

## Tones

| Class | Token | Use |
| --- | --- | --- |
| `.tone-neutral` | `--muted` | Neutral metric |
| `.tone-warn` | `--cortex` | Warning metric |
| `.tone-bad` | `--constraint` | Bad metric or cause |
| `.tone-good` | `--feature` | Good metric or action |
| `.tone-measure` | `--decision` | Measurement panel |
| `.tone-cause` | `--constraint` | Cause panel |
| `.tone-action` | `--feature` | Action panel |
| `.tone-diff` | `--cortex` | Diff panel |
| `.tone-question` | `--gotcha` | Question panel |
| `.tone-source` | `--lesson` | Source panel |

Apply one tone class to each panel or KPI tile. The panel index, KPI delta,
sparkline, chart line, chart dots, recent changes rail, numbered list, and alert
states inherit it.

## Check before publish

1. Confirm that the page links `vendor/spectre-dashboard.css` and nests its
   content under `.spectre-dashboard`.
2. Confirm that the overview header with `.kicker-mark`, `.answer-lead`
   conclusion, and `.decision-meta` 4-column definition grid appear first, with
   no chips.
3. Confirm that `.decision-meta` has a top rule and four `.meta-item` entries
   with uppercase `.meta-key` above `.meta-value`.
4. Confirm that the `.kpi-grid` has four `.kpi` tiles with a tone class, a
   `.kpi-head` with `.kpi-label` and an inline `.spark` SVG polyline, a
   `.kpi-value`, and a `.kpi-delta`. Confirm that the sparkline sets no raw SVG
   color.
5. Confirm that the panel grid uses a 7/5 split on every row and every panel
   head has a divider, a `.panel-index`, a `.panel-title`, and a right-aligned
   `?` `.panel-info` icon with `data-tip` and `aria-label`.
6. Confirm that the chart panel has a `.chart-frame` with `svg.chart`, the
   `.chart-grid`, `.chart-target`, `.chart-marker`, `.chart-line`, `.chart-dot`,
   `.chart-text`, and `.chart-label` parts, and a `.chart-key` legend with
   `.key-line` and `.key-target`.
7. Confirm that the service health list uses `.status-list` rows with
   `.status-dot`, `.status-name`, `.status-metric`, and `.status-label`, and
   that the dots and labels carry `.is-good` or `.is-watch`.
8. Confirm that the table uses a `.table-wrap` and a fixed-layout
   `table.dash-table` with a five-column `colgroup` in the `.col-endpoint`,
   `.col-req`, `.col-p99`, `.col-err`, and `.col-trend` order, and that trend
   cells use `.delta-good` or `.delta-watch`.
9. Confirm that recent changes use `.recent-rail` rows with `.rail-time`,
   `.rail-dot`, and `.rail-copy`, and inline `.change-pr` links.
10. Confirm that capacity uses `.capacity`, `.meter-row`, `.meter-head`,
    `.meter-label`, `.meter-value`, `.meter-track`, `.meter-fill` with one meter
    width class, and `.meter-note`.
11. Confirm that alerts use `.alert-list` with plain bordered `.alert-item`
    cards, no left accent ribbon, `.is-watch` or `.is-resolved` state, an
    `.alert-dot`, an `.alert-title`, and an `.alert-meta`.
12. Confirm that Sources is the only section with file references: a
    `.panel.tone-source` numbered list with title, path in `code`, and linked
    `.commit-link` anchors.
