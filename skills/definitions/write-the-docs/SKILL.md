# Write the docs

Build or rebuild a project's `docs/` folder and the README that leads into it.
The folder is a path from a cold reader's first question to the one page that
answers it. It is not a copy of the source tree.

Load `technical-writing` before you draft a page, and follow its six passes on
every page. Load `principle-progressive-disclosure` before you decide what stays
on the first layer and what moves a link down. This skill owns the folder, the
order of its pages, and the split between layers. `technical-writing` owns one
page's mode and its sentences. `how` and `teach` explain a subsystem in the
conversation and write no folder.

## Start

1. Read the project
2. Fix the readers and the entries
3. Draw the folder map
4. Write the top layer
5. Write the pages
6. Check the folder

## Phase A: Read the project

1. Read the README, the package manifest (`package.json`, `pyproject.toml`,
   `Cargo.toml`, `go.mod`), the config schema, the CLI help, and the public
   entry points.
2. Write an inventory of every surface the docs will name: commands, tools,
   endpoints, config keys, errors, and imports. Give each row a source path or
   the command you ran. Record the version or date the inventory describes.
3. Read the existing `docs/` folder. Read its index and any docs check or
   template the repository ships. An existing URL or anchor is a contract. Keep
   its path or link the old path to the new one before you move a page.
4. Mark what you did not run. A command you never ran gives a hypothesis, not
   an output.

Check: every public surface on the page has a path or command from the project,
and no feature comes from memory. A behavior you cannot find in code or tests
stays out of the docs until the user confirms it. If the code, tests, and prose
disagree, follow the code and tests.

If a command fails, record what it printed and read the code that owns it. Fix
the command or the draft from that output. Do not write around a failed command.

## Phase B: Fix the readers and the entries

Read `references/patterns.md` for folder layouts, the four page modes, and the
layer rubric.

1. Pick the entry page. The README is for the cold visitor: what the project is,
   who it serves, its status, and the first command or link. When the docs set
   has three or more pages, add `docs/README.md` as the map from reader question
   to page.
2. Name the readers by situation, not by persona: first run, a task in the
   product, a config change, a migration, a maintainer audit. Write the first
   question each reader brings.
3. Give every content page one mode from `technical-writing`: tutorial,
   how-to, reference, or explanation. Give it one primary question. The README
   and the map are navigation layers: a one-line answer and links by question.
   Do not load either with a tutorial or a full option table.
4. Keep the smallest set of pages that covers the inventory. Keep one page per
   question, and put exhaustive lists on a reference page instead of a guide.

Check: every page names its reader, its mode, and the one question it answers.
No page serves two modes, and no reader has a page with no question. If a page
serves two modes, split it. If no reader names a page, drop it.

If an existing folder has links from outside the docs, keep those paths and
build the missing layers around them. Do not rearrange an existing URL tree for
taste.

## Phase C: Draw the folder map

1. Write the map as a table before you write prose: `Page | Mode | Question it
   answers | Next link`. Start from the readers in Phase B and place each page
   where a reader meets it.
2. Apply `principle-progressive-disclosure` to every row and link. The entry
   answers the arriving question by itself. Each link label states the question
   on the other side. One page owns each fact, and the others link to that owner.
   Warnings, prerequisites, and the first executable step stay on the entry
   layer.
3. Keep the content two links deep from the map: the map names a question, and a
   page answers it. A branch that needs a third page link hides two topics.
   Split the topics and give each a direct row.
4. Move full tables, error lists, and changelog-like detail off guides into
   reference pages. A reference page may carry the whole table on its first
   screen, because the reader came for the table.

Check: every page appears once on the map, every link points to a page that
exists, and no fact appears on two pages with two owners. Read only the link
labels: a missed reader question means the label or the split is weak.

If the map cannot hold the questions without nesting deeper, split a mode into
two pages. If two pages claim the same question, merge them or give one a
narrower question. Fix the map before you draft pages.

## Phase D: Write the top layer

1. Load `technical-writing` now, and follow all six of its passes on the page
   you draft.
2. Write the landing page first: one sentence that says what the project is and
   who it serves, its status, the first working command or example, and links
   grouped by the reader's question. Leave internals and the full option list to
   their own pages.
3. Write the map next. One row per page, ordered by the question order in
   `principle-progressive-disclosure`. Use task names and questions in the row
   labels, not file names or module names.
4. Run the first pass of `technical-writing` over both navigation pages: every
   sentence addresses the reader, and every link label names the destination.

Check: a reader who reads only the landing page can say what the project is,
whether it applies, and the next action. The map route from a row to its page
takes one click. A landing page that needs a setup paragraph before the
definition moves the definition above it.

If the README already mixes long reference content with the introduction, move
the reference content to a reference page and leave a named link. Do not delete
a fact without a page that owns it.

## Phase E: Write the pages

1. For each page, confirm its mode and its one question. Write the answer at the
   top of the page and the detail below it in the order the reader asks. A page
   follows the same disclosure rule as the folder: first screen answers the
   question, later sections add detail.
2. Keep the mode's shape:
   - **Tutorial:** the reader builds a visible result early. Every step names
     the output the reader can see.
   - **How-to:** one goal, numbered steps, the happy path first, the one common
     variation after it.
   - **Reference:** facts, options, defaults, limits, and errors in a table that
     mirrors the surface. No lesson and no rationale.
   - **Explanation:** reasons, constraints, history, and the alternative that
     lost. No step list.
3. Use the real names from the inventory: paths, symbols, flags, and versions.
   Copy commands from a run, not from memory. Link to a source path for a detail
   the reader will verify.
4. Keep prerequisites, warnings, and destructive effects before the step they
   guard, on the page that carries the step. Never move them one link down.
5. Link to another page by the question it answers. Do not restate a fact that
   page owns. If a page needs a long table, move the table to a reference page
   and keep the short path where the reader acts.

Check: every page opens with its answer, every heading states a task or an
outcome, and every command uses a path or symbol that exists. No page teaches
two modes. Every surface from the inventory appears on a reference page or on
the open-gap list. If a page needs a second mode, split it. If a fact is missing,
read its source.

If a page grows past its one question, split it and add both rows to the map. If
an example fails, fix the example or mark it unverified and report it. Do not
hide a failed example behind a note.

## Phase F: Check the folder

Run these checks, in order:

1. Every relative link and anchor resolves, and every page on the map exists.
2. Every command in the tutorial and the how-to pages runs from the documented
   start state. Compare its output with the text in the page.
3. Every surface in the inventory appears on a reference page or in the gap list
   you hand back.
4. No fact has two owners. Search each definition, default, and warning across
   the docs folder and leave one home.
5. A cold read of the landing page answers what it is, whether it fits, and the
   next action. A cold read of the map finds a route to a task by labels alone.
6. Run the repository's docs check when one exists (`bun run docs.check`,
   `npm run docs`, or the project's command), and run `tools.spectre.prose` on
   the Markdown files you wrote.

If a check fails, fix the file and rerun that check once. If it still fails,
stop and report the failing check and the page. Do not ship a page with a claim
you did not run.

## Outputs

The pages written or changed, each with its mode and the one question it
answers. The folder map with every page and link. The commands you ran and their
results, including what failed. Open gaps, unverified examples, and assumptions
about the reader or scope.
