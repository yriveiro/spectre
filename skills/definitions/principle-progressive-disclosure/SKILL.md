# Principle: Progressive Disclosure

A document is a stack of layers, and each layer answers the question that made
the reader open it. The reader stops at the layer where the answer appears, so
that layer must hold a complete answer on its own. The layer below adds detail
for the reader who has a follow-up question, and its link names that question.
Progressive disclosure orders those layers by the reader's questions, not by
the writer's outline. `technical-writing` picks the mode of one page and
sharpens its sentences. This principle owns what a reader can know from the
first screen and where the rest waits. It is not the agent token budget in
`principle-guard-the-context-window`.

The test is one sentence: can a reader act on the first layer without opening
the next link, and does the next link say what the reader will find there? A
layer that needs the layer below to make sense is a page split in the wrong
place. A layer that repeats what the reader read above wastes the click that
brought them there. A first layer that hides a prerequisite or a destructive
effect tricks the reader into an action. All three failures read as thorough
documentation.

## The moves

**Order by the reader's question stack.** A reader asks five questions in a
fixed order: what is this, does it work for my case, how do I start, how do I do
X, and what is every option. Answer them in that order on the page and in the
map. Installation before the one-line purpose, or a field table before the
first working example, answers the writer's order instead.

**Give the first layer a complete answer at its altitude.** The title, the
one-sentence definition, who it serves, its status, and the first action or a
working example must stand alone. A reader who reads only that layer knows
whether the document applies and what to do next. Cut every sentence that only
makes sense after the reader scrolls.

**Split by frequency, not by length.** The first layer holds what most readers
need on most visits. Options, limits, edge cases, and internals move one link
down. A reference page the reader arrived to scan keeps its full table on
arrival. Length is not the reason to split a page, and a short page with two
questions still needs two pages.

**Keep every prerequisite, warning, and first step on the layer that needs it.**
Disclosure defers detail, never a fact that decides whether the reader can act.
A required permission, a destructive effect, or the one command that starts the
task stays visible before the reader follows a link. Put the warning before the
step it guards.

**Let the label carry the question.** Link text names the content or the
question the next layer answers, such as "Set the timeout" or "Every config
key". "Learn more", "Details", and a bare file name hide what the click buys.
Headings are the other map, so a reader who scans only the heading levels
should see the argument. A link opens at its own answer and offers a way back
to the layer above.

**Keep one home for each fact.** Put the definition in the overview, the reason
in the explanation, and the full contract in the reference. A layer points to
that home instead of restating it. When a fact changes, one file changes. The
deeper layer adds what the earlier one omitted and never repeats it.

**Count the steps between the map and any page.** A landing page, one topic
page, and one reference file cover most docs. A chain deeper than two links
from the map usually hides two topics in one branch. Split the topics and give
each a direct row on the map.

**Fold long detail into a linked reference file, not an accordion.** A long
page opens with the short answer and the common path. Headings carry the next
questions, and exhaustive tables move to a reference file behind a named link.
An accordion that hides the only answer on the page adds a click and keeps the
reader at the same layer.

**Test each layer with a cold reader.** Hand only the first layer to a reader
who has not seen the project, and ask what it is, whether it fits, and the next
action. If the reader needs the next layer to answer, move that fact up. Then
give a returning reader a task with only the map and check that a heading or a
link label leads to the right page.

## What this principle is not

- **Not hiding content behind a click to make a page look short.** Progressive
  disclosure splits information by the question it answers. A toggle, a
  collapsed section, or an "advanced" link that defers the only answer is
  progressive reveal, and it adds a step.
- **Not a summary that repeats the page.** A top layer gives the reader enough
  to decide and act. A summary that lists every heading of the detail page is
  a second copy that drifts from the first.
- **Not a rule against a full reference table.** A reader who opens a lookup
  page wants the whole table on screen. Disclosure orders the path to that
  table and keeps the table complete.
- **Not the agent context window.** `principle-guard-the-context-window` spends
  a finite token budget across a session. This principle orders what a person
  reads in a document. `principle-minimize-reader-load` owns how a reader
  traces code.
