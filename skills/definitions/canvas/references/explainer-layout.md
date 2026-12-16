# Explainer layout

An explainer is a one-page answer. It leads with the conclusion, then shows the
scope, the causes, the measurements, and the evidence. A `page` canvas links the
built-in explainer kit in the page head:

```html
<link rel="stylesheet" href="vendor/spectre-explainer.css">
```

The canvas tool attaches the stylesheet. The kit carries the design tokens,
tone classes, panel grid, metrics, chart frame, numbered timeline, icon badges,
and citation chips. Make the page content a direct child of
`.spectre-explainer`.

## Answer first

Use this order inside `.spectre-explainer`:

1. `.answer` with a `.summary-label` header. The header holds `.kicker-mark`
   and the word Answer. Put the conclusion in `.answer-lead`.
2. A `.scope` block with its own `.summary-label` header and `.scope-text`.
   Keep the Scope block before the causes. Do not add a divider above Scope.
3. A `.block-section` with a `.summary-label` header such as Why this happened.
   Put the numbered cause list in `.numbered-list`.
4. `.metrics` with four `.metric` cards. Keep the text left aligned and center
   the `.metric-body` group in each card.
5. `.grid` with `.panel` articles. Use a 7/5 split on every row: `.span-7` then
   `.span-5`. Keep the same column boundaries on every row.
6. `.cite` anchors point to source entries. Write the target in the chip text,
   for example `inventory-client.ts:41`, and never a bare number. Give each
   source entry an id such as `src-1`.

Keep a 24px gap above a section header when content comes before it. A `.scope`
block and `.answer-lead` already carry that bottom gap in the kit.

## Headers and icons

Use `.summary-label` for every page section header. Each `.panel` has a
`.panel-head` with a `.panel-index` badge, a `.panel-title` header, and a
`.panel-info` icon aligned right. Put the panel explanation in `data-tip` and
`aria-label`. Do not show the explanation as a paragraph. The kit draws a
divider under every panel head.

Use these icon sizes:

- 24px squares for check lists and question lists.
- 32px squares for the numbered timeline.
- 20px circle for the panel info icon.

Do not add shadows.

## Numbered lists and tone

Show every numbered list as a connected timeline:

- `ol.numbered-list`
- `li.numbered-step` with `span.numbered-num` and `.numbered-copy`
- `.numbered-title` and `.numbered-text` inside `.numbered-copy`

All numbers and rails inherit the block tone. Do not add a tone class to each
item. A `.panel.tone-cause` makes its numbers red. A `.panel.tone-source` makes
its numbers violet. The header index badge uses the same tone as its numbers.

## Charts and diffs

Put a chart in `.chart`. The frame holds the bars, the `.chart-key` legend, and
a top divider above the key. `.bar-before` and `.key-before` share one color.
`.bar-after` and `.key-after` use the same `--tone` variable.

Put a code diff in `.diff` with `.diff-line` rows. Add `.add` or `.del` to a
row. Put the source path above the diff in `.code-path`.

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

Apply one tone class to each panel. The panel index, numbered list, chart bars,
and markers inherit it.

## Check before publish

1. Confirm that Answer, Scope, and the cause list appear in that order.
2. Confirm that the panel grid uses a 7/5 split on every row.
3. Confirm that every panel head has a divider and a right-aligned info icon.
4. Confirm that every numbered list uses the connected timeline and inherits its
   block tone.
5. Confirm that every citation chip names its target and links to a source id.
6. Confirm that the chart key sits inside the chart frame and matches the bars.
