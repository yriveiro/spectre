# Runbook layout

A runbook or operational procedure is a `page` canvas with the runbook kit.
Link the stylesheet in the page head:

```html
<link rel="stylesheet" href="vendor/spectre-runbook.css">
```

The canvas tool attaches the stylesheet. The kit carries the design tokens, the
semantic tone classes, the overview block, the 12-column panel grid, the trigger
list, the at a glance facts, the rollback procedure timeline, the command block,
the gate table, the escalation ladder, the numbered source timeline, and the
follow-up tickets. Make the page content a direct child of `.spectre-runbook`.

## Overview first

Use this order inside `.spectre-runbook`:

1. A `.summary-label` header with `.kicker-mark` and a word such as Runbook. Put
   the procedure outcome in `.answer-lead`.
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

## Trigger panel

Put the trigger conditions in a `.trigger-list` list. Each row holds a 24px
`.trigger-mark` badge with a `!` and the condition text. Add a `.trigger-note`
line below the list for the rule that starts the runbook. Apply a tone class
such as `.tone-question` to the panel.

## At a glance panel

Put the quick facts in a `.glance-facts` `<dl>` with label and value rows. Wrap
each row in a `div` with a `dt` label and a `dd` value. The kit draws a rule
between rows and sets the label column. Put paths and flags in `code`.

## Rollback procedure panel

Use a `.panel.tone-measure` for the ordered procedure. Put the steps in a
`.run-list` of `.run-step` rows. Each row holds:

- A 32px `.run-num` badge. The kit draws a vertical rail between steps.
- A `.run-body` block with a `.run-title` name, a `.run-text` explanation, an
  optional `.run-warning` dashed callout, a command block, and a `.run-verify`
  line.

Put each command in a `.cmd-block`. Add a `.cmd-head` label line above
`<pre class="cmd-code"><code>`. The canvas highlighter marks the `code` content
as bash. End each step with a `.run-verify` line. The kit draws a ✓ badge and
the line starts with `Verify.`.

## Verify recovery panel

Put the gate in a `.verify-table-wrap` around a fixed-layout `table.verify-table`.
Use a `colgroup` with three column classes in order: `.col-signal` at 34%,
`.col-target` at 34%, and `.col-window` at 32%. Use Signal, Target, and Window as
the three column headers. The Target column inherits the panel tone color. Apply
a tone class such as `.tone-good` to the panel.

## Escalate if still failing panel

Put the escalation steps in an `.esc-ladder` list. Each row holds:

- A `.ladder-time` label such as `5 min`, `10 min`, `15 min`, or `Every 5 min`.
- A `.ladder-dot` on the vertical rail.
- A `.ladder-copy` block with a `strong` target name and a `p` line that gives
  the condition and action separated by ` · `.

## Sources

Sources is the single dedicated section for file references. Use a
`.panel.tone-source` with a `.numbered-list` of `.numbered-step` items. Each
item shows a title, the path in `code`, and a linked `.commit-link` anchor to
the code at that commit. Do not put inline source chips in any other block. All
file references live in Sources.

## Post-runbook panel

Put follow-up work in a `.follow-tickets` list of issue-style rows. Each row
holds:

- A `.ticket-top` row with a `.ticket-id` such as `RUN-1` through `RUN-4` and a
  `.ticket-state` pill that reads `Open`.
- A `strong` title.
- A `p` description.

Apply a tone class such as `.tone-action` to the panel.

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

Apply one tone class to each panel. The panel index, trigger mark, run numbers,
verification table target column, escalation rail, numbered list, and ticket
state inherit it.

## Check before publish

1. Confirm that the page links `vendor/spectre-runbook.css` and nests its
   content under `.spectre-runbook`.
2. Confirm that the overview header with `.kicker-mark`, `.answer-lead`
   conclusion, and `.decision-meta` 4-column definition grid appear first, with
   no chips.
3. Confirm that `.decision-meta` has a top rule and four `.meta-item` entries
   with uppercase `.meta-key` above `.meta-value`.
4. Confirm that every panel row uses a 7/5 split with `.span-7` then `.span-5`,
   and every panel head has a divider, a `.panel-index`, a `.panel-title`, and a
   right-aligned `?` `.panel-info` icon with `data-tip` and `aria-label`.
5. Confirm that the trigger panel uses `.trigger-list` rows with a 24px
   `.trigger-mark` `!` badge and a `.trigger-note` line below the list.
6. Confirm that the at a glance panel uses a `.glance-facts` `<dl>` with
   label/value rows separated by rules.
7. Confirm that the rollback procedure is a `.panel.tone-measure` with a
   `.run-list` of `.run-step` rows, 32px `.run-num` badges, a `.run-body` with
   `.run-title`, `.run-text`, optional `.run-warning`, a `.cmd-block` with
   `.cmd-head` and bash-highlighted `<pre class="cmd-code"><code>`, and a
   `.run-verify` line with a ✓ badge and `Verify.`.
8. Confirm that the verify recovery panel uses `.verify-table-wrap` and a
   fixed-layout `table.verify-table` with a `.col-signal` 34% / `.col-target`
   34% / `.col-window` 32% `colgroup`, Signal / Target / Window columns, and a
   tone color on the Target column.
9. Confirm that the escalate if still failing panel uses an `.esc-ladder` with
   `.ladder-time`, `.ladder-dot`, and `.ladder-copy` rows, and that the time
   labels read `5 min`, `10 min`, `15 min`, and `Every 5 min`.
10. Confirm that Sources is the only section with file references: a
    `.panel.tone-source` `.numbered-list` with title, path in `code`, and linked
    `.commit-link` anchors, and that no other block holds inline source chips.
11. Confirm that the post-runbook panel uses a `.follow-tickets` list with
    `.ticket-top` rows, a `.ticket-id` from `RUN-1` to `RUN-4`, an `Open`
    `.ticket-state` pill, a `strong` title, and a `p` description.
