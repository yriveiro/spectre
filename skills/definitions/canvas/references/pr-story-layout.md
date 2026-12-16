# PR story layout

A PR story walkthrough is a `page` canvas with the PR story kit. Link the
stylesheet in the page head:

```html
<link rel="stylesheet" href="vendor/spectre-pr-story.css">
```

The canvas tool attaches the stylesheet. The kit carries the design tokens, the
semantic tone classes, the overview block, the story step timeline, the evidence
cards, the 12-column panel grid, the check list, the inline diff notes, the
numbered timeline, and the citation chips. Make the page content a direct child
of `.spectre-pr-story`.

## Overview first

Use this order inside `.spectre-pr-story`:

1. A `.summary-label` header with `.kicker-mark` and the word Overview. Put the
   conclusion in `.answer-lead`.
2. A `.decision-meta` block with four `.meta-item` entries. Each entry holds an
   uppercase `.meta-key` above a `.meta-value`. A value may hold `code`. The kit
   draws a top rule above the block and a 4-column definition grid. Do not use
   chips for these fields.
3. A `.grid` of `.panel` articles. Use a 12-column grid and a 7/5 split on every
   row: `.span-7` then `.span-5`. Keep the same column boundaries on every row.

## Story panels

The full-width story panel uses `.panel.tone-measure`. Put the walkthrough in an
ordered `.story-list` of `.story-step` rows. Each row has three columns:

- A 32px `.story-num` number. The kit draws a connecting rail between rows. The
  number and rail inherit the panel tone.
- A `.story-copy` block with a `.story-title` and a `.story-text`. Add a
  `.story-chips` line with `.code-chip` entries only when the evidence header
  does not already carry the path or range.
- A `.story-evidence` card on the right.

Each evidence card starts with a `.snippet-head` holding a `.snippet-file` and a
status pill `.snippet-lines`. Use `.is-new`, `.is-modified`, or `.is-pass` on the
pill. The kit tints the pills and adds no shadow. Put one of these bodies under the
header:

- A `pre.snippet` code block.
- A `.diff` with `.diff-line` rows and `.add` or `.del` on a row.
- A `.trace` timeline with `.trace-head`, `.trace-row`, and `.trace-bar`
  variants `.is-root`, `.is-wait`, and `.is-blocked`, plus `.trace-ms` and a
  `.trace-note`.
- A `.test-lines` list with a `.test-mark` on each line.

## Panels

Use a `.panel` for each block. Each `.panel` has a `.panel-head` with a
`.panel-index` badge, a `.panel-title` header, and a `.panel-info` icon aligned
right. Put the panel explanation in `data-tip` and `aria-label` and show a `?` in
the icon. The kit draws a divider under every panel head.

## Verification panel

Put the verification checks in a `.checks` list. Use a `.check-facts` `<dl>`
inside a check with three rows: `Command`, `Result`, and `Source`. Put the
command on its own row, the result on its own row, and the citation on its own
row. Write bash commands in `.cmd-code` with sh or bash syntax highlighting. Point
a commit reference at the code at that commit with a `.commit-link` anchor.

## Reviewer panel

Put reviewer notes inline with the diff. Use an `.annot-sources` grid of
`.annot-source` blocks grouped by source file. Each block starts with an
`.annot-source-head` holding a path `.code-chip` and a status pill `.is-new` or
`.is-modified`. The `.annot-diff` body holds `.annot-line` rows with `.is-add`
or `.is-del` and an `.annot-note` block placed directly under the line it refers
to. Keep the `.note-q` label inline with the question text. Do not repeat a
`file:line` chip inside a note.

## Sources and local review

Show every numbered list as a connected timeline:

- `ol.numbered-list`
- `li.numbered-step` with `span.numbered-num` and `.numbered-copy`
- `.numbered-title` and `.numbered-text` inside `.numbered-copy`

The timeline inherits the block tone. Do not add a tone class to each item. In
the sources panel, show each path as visible text and link every commit through a
`.commit-link` anchor. Never leave a bare unlinked commit in the text.

The review locally panel uses `.checks` rows with a `.command-row` and a
`.cmd-code` bash-highlighted command.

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

Apply one tone class to each panel. The panel index, story numbers, numbered
list, trace bars, check marks, and annotation notes inherit it.

## Check before publish

1. Confirm that the page links `vendor/spectre-pr-story.css` and nests its
   content under `.spectre-pr-story`.
2. Confirm that the overview header, decision meta, and story panel appear in
   that order.
3. Confirm that the decision meta uses the 4-column definition grid and not
   chips.
4. Confirm that the story panel is full width with `.panel.tone-measure`, and
   that every step has a number, copy, and evidence card.
5. Confirm that `.story-chips` appear only when the evidence header does not
   carry the path or range.
6. Confirm that every evidence header uses a status pill with `.is-new`,
   `.is-modified`, or `.is-pass`, and that the card adds no shadow.
7. Confirm that the panel grid uses a 7/5 split on every row and every panel
   head has a divider and a right-aligned `?` info icon.
8. Confirm that every verification check puts `Command`, `Result`, and `Source`
   on separate `.check-facts` rows and links every commit through `.commit-link`.
9. Confirm that every reviewer note sits directly under its diff line and names
   no duplicate `file:line` chip.
10. Confirm that the sources timeline shows paths and linked commits, and that
    the local review commands are bash-highlighted in `.cmd-code`.
