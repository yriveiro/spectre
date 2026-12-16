# Plan layout

A plan or phased roadmap is a `page` canvas with the plan kit. Link the
stylesheet in the page head:

```html
<link rel="stylesheet" href="vendor/spectre-plan.css">
```

The canvas tool attaches the stylesheet. The kit carries the design tokens, the
semantic tone classes, the overview block, the panel grid, the roadmap gantt
chart, the phase cards, the metrics and measurement table, the numbered
timeline, the check list, the gate ticket, and the source timeline. Make the
page content a direct child of `.spectre-plan`.

## Overview first

Use this order inside `.spectre-plan`:

1. A `.summary-label` header with `.kicker-mark` and a word such as Goal. Put
   the goal in `.answer-lead`. Add no chips and no citation to the overview
   lead.
2. A `.decision-meta` block with four `.meta-item` entries. Each entry holds an
   uppercase `.meta-key` above a `.meta-value`. The kit draws a top rule above
   the block and a 4-column definition grid. Do not use chips for these fields.
3. A `.grid` of `.panel` articles. Use a 12-column grid and a 7/5 split on every
   row: `.span-7` then `.span-5`. Keep the same column boundaries on every row.

## Panels

Use a `.panel` for each block. Each `.panel` has a `.panel-head` with a
`.panel-index` badge, a `.panel-title` header, and a `.panel-info` icon aligned
right. Put the panel explanation in `data-tip` and `aria-label` and show a `?` in
the icon. The kit draws a divider under every panel head.

## Roadmap panel

Put the phased roadmap in a full-width `.panel.tone-measure`. Inside it, place
a `.gantt` with:

- A `.gantt-head` row naming Phase in its `.gantt-label` and the five weeks,
  W1 through W5.
- One `.gantt-row` per phase: `.gantt-p1`, `.gantt-p2`, and `.gantt-p3`. Each
  row holds a `.gantt-label` and a `.gantt-slot` with a `.gantt-bar`. The kit
  gives each phase row its own bar tone.
- A `.gantt-gates-row` holding `.gantt-gates` with `.gantt-gate.gate-1` and
  `.gantt-gate.gate-2` on the week columns where a gate review falls.
- A `.gantt-note` explaining the gate rule.

Bars show active work only. A gate review blocks each next phase until its exit
criteria pass.

## Phases section

Add a `.summary-label` header and a `.phase-grid` of three columns of
`.phase-card` cards. Apply `.tone-measure`, `.tone-good`, and `.tone-source` to
the cards in order. Each card holds:

- A `.phase-head` header with a `.phase-kicker` carrying `.phase-index` and
  `.phase-window`, then an `h3` phase name.
- A `.phase-goal` sentence.
- A `.phase-list` with one ✓ item per deliverable.
- A `.phase-exit` footer starting with `Exit gate.` and the pass condition.

Keep inline source chips out of phase cards.

## Success metrics panel

Put four `.metric` tiles in a `.metrics` grid. Each tile holds an uppercase
`.metric-label`, a `.metric-value`, and a `.metric-delta`. Below the tiles, add
a `.subsection-title` styled as a block header with a tone dot and a top rule.
Under it, place a `.measure-table-wrap` with a `table.measure-table`. The table
uses a fixed layout and a `colgroup` with three proportions: 24% Signal, 44%
Rule, and 32% Destination. Table cells carry no citation chips.

## Numbered panels

Show every numbered list as a connected timeline:

- `ol.numbered-list`
- `li.numbered-step` with `span.numbered-num` and `.numbered-copy`
- `.numbered-title` and `.numbered-text` inside `.numbered-copy`

The timeline inherits the block tone. Do not add a tone class to each item.

## Rollback and guardrails

Put rollback and guardrails in a `.checks` list. Each item holds a `strong` line
and a `p` explanation. The kit draws the ✓ mark in a square that inherits the
block tone.

## Sources

Sources is the single dedicated section for file references. Use a
`.panel.tone-source` with a `.numbered-list` of `.numbered-step` items. Each
item shows a title, the path in `code`, and a linked `.commit-link` anchor to
the code at that commit. Do not put inline source chips in any other block. All
file references live in Sources.

## Next gate

Put the next gate in a `.panel.tone-measure` with a `.gate-ticket`:

- A `.gate-ticket-band` containing a `.gate-badge` and a `.gate-when` timing
  label.
- A `.gate-ticket-body` with a `.gate-date-block` holding the `.gate-big-date`
  and `.gate-time`, and a `.gate-ticket-copy` holding the title, description,
  and a `.gate-chips` line of threshold chips.
- A `.gate-option-footer` owner line.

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

Apply one tone class to each panel or phase card. The panel index, phase
kickers, bars, numbered list, checks, and table headers inherit it.

## Check before publish

1. Confirm that the page links `vendor/spectre-plan.css` and nests its content
   under `.spectre-plan`.
2. Confirm that the overview header, decision meta, and panel grid appear in
   that order, with no chips and no citation on the overview lead.
3. Confirm that the decision meta uses the 4-column definition grid and not
   chips.
4. Confirm that the panel grid uses a 7/5 split on every row and every panel
   head has a divider and a right-aligned `?` info icon.
5. Confirm that the roadmap panel is `.panel.tone-measure` with a five-week
   `.gantt`, three phase rows with distinct bar tones, both gate rows, and a
   note.
6. Confirm that the phases section uses three `.phase-card` columns with the
   three tones, a `.phase-kicker`, h3, goal, ✓ list, and `Exit gate.` footer,
   with no inline source chips.
7. Confirm that the metrics panel has four `.metric` tiles, a
   `.subsection-title` with a tone dot and top rule, and a fixed-layout
   `table.measure-table` with 24/44/32 colgroup proportions and no citation
   chips.
8. Confirm that numbered lists use the connected timeline and inherit the block
   tone, and that rollback and guardrails use `.checks`.
9. Confirm that Sources is the only section with file references: a
   `.panel.tone-source` timeline with title, path in `code`, and linked
   `.commit-link` anchors.
10. Confirm that the next gate is a `.panel.tone-measure` with a `.gate-ticket`
    band, date block, copy with threshold `.gate-chips`, and owner footer.
