# Comparison layout

A comparison or decision page is a `page` canvas with the comparison kit. Link
the stylesheet in the page head:

```html
<link rel="stylesheet" href="vendor/spectre-comparison.css">
```

The canvas tool attaches the stylesheet. The kit carries the design tokens, the
semantic tone classes, the option and panel grids, the matrix table, and the
numbered timeline. It also carries the check list and the citation chips. Make
the page content a direct child of `.spectre-comparison`.

## Recommendation first

Use this order inside `.spectre-comparison`:

1. A `.summary-label` header with `.kicker-mark` and the word Recommendation. Put
   the conclusion in `.answer-lead`.
2. A `.decision-meta` block with four `.meta-item` entries. Each entry holds an
   uppercase `.meta-key` above a `.meta-value`. The kit draws a top rule above
   the block and a 4-column definition grid. Do not use chips for these fields.
3. An `.options` grid of three `.option-card` articles. The kit uses three equal
   columns.
4. A `.grid` of `.panel` articles. Use a 7/5 split on every row: `.span-7` then
   `.span-5`. Keep the same column boundaries on every row.

## Option cards

Each `.option-card` is a grid with five rows:

- An `.option-head` header. Put an `.option-kicker` row with `.option-index` and
  `.option-badge` first. Then write the option name in an `h2`. The kit draws a
  divider under `.option-head`.
- A `.option-summary` sentence.
- A `.stat-row` grid of three `.stat-cell` entries. Each cell holds an uppercase
  `.stat-label` above a five-segment `.level-bars` group. Do not show a number or
  a word rating beside the bars. Give each `.level-bars` an `aria-label` with the
  rating. The bars inherit the card tone.
- A `.pros-cons` list. Use the `.pro` class with a ✓ `.pc-mark` for a benefit and
  the `.con` class with a × `.pc-mark` for a cost.
- An `.option-footer` under one separator. Put a `Source.` line and a `Best for.`
  line in the same text style. Use `strong` for the two labels.

The effort scale runs from 1 to 5. One is low effort and five is high effort. Mark
the filled segments with `.is-on` inside `.level-bars`. Do not print Low, Medium,
or High as visible text.

## Panels and matrix

Use a `.panel` for each block. Each `.panel` has a `.panel-head` with a
`.panel-index` badge, a `.panel-title` header, and a `.panel-info` icon aligned
right. Put the panel explanation in `data-tip` and `aria-label` and show a `?` in
the icon. The kit draws a divider under every panel head.

Put the criteria matrix in `.matrix-wrap` with a `table.matrix`. The table uses a
fixed layout. Use a `colgroup` with a `.col-criterion` column at 22% and a
`.col-option` column at 26% for each option.

- The first column holds the criterion in a `.criterion` cell.
- A characteristics cell holds a `.fact` line and a `.note` line as plain text.
  Do not score a characteristic cell.
- An effort cell holds an `.effort` wrapper with `.level-bars` and a `.note`.

Put the 1 to 5 scale explanation in the panel `?` tooltip. Do not add a visible
legend row or a group row to the matrix table.

## Numbered lists, checks, and citations

Numbered lists use the connected timeline:

- `ol.numbered-list`
- `li.numbered-step` with `span.numbered-num` and `.numbered-copy`
- `.numbered-title` and `.numbered-text` inside `.numbered-copy`

All numbers and rails inherit the block tone. Do not add a tone class to each
item. A `.panel.tone-cause` makes its numbers red. A `.panel.tone-source` makes
its numbers violet. The header index badge uses the same tone as its numbers.

Checks use `ul.checks` with `strong` and `p`. The kit draws the ✓ mark in a
square. The mark inherits the block tone.

Citations use `.cite` anchors. Write the target in the chip text, for example
`compose.ts:124`, and never a bare number. Give each source entry an id such as
`src-1`.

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

Apply one tone class to each panel or option card. The panel index, option index,
option badge, effort bars, numbered list, and markers inherit it.

## Check before publish

1. Confirm that the recommendation header, decision meta, option cards, and
   panels appear in that order.
2. Confirm that the page links `vendor/spectre-comparison.css` and nests its
   content under `.spectre-comparison`.
3. Confirm that the decision meta uses the 4-column definition grid and not
   chips.
4. Confirm that every option card has a header divider, a stat row, a pros-cons
   list, and one footer separator.
5. Confirm that every effort rating uses five bar segments and no visible Low,
   Medium, or High text.
6. Confirm that no matrix cell scores a characteristic and the table has no
   legend or group row.
7. Confirm that the panel grid uses a 7/5 split on every row.
8. Confirm that every numbered list, check list, and citation follows the tone
   and label rules.
