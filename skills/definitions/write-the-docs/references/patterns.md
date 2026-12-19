# Docs folder patterns

Reference for `write-the-docs`. Pick the smallest layout that covers the
project, then check every page against the layer rubric.

## Layouts

| Project shape | Layout | Use when |
| --- | --- | --- |
| Single page | `README.md` | One command or library with a short surface. Keep the definition, first example, and full reference table in the README. |
| Docs set | `README.md`, `docs/README.md`, then one page per question grouped by mode | Three or more pages, or a reader who needs a map before a task page. |
| Library or CLI | `docs/getting-started.md`, `docs/how-to/<task>.md`, `docs/reference/<surface>.md`, `docs/explanation/<topic>.md` | Each mode has a natural home and the reader arrives with either a task or a lookup. |
| Application or service | `docs/getting-started.md`, `docs/how-to/<task>.md`, `docs/reference/config.md`, `docs/explanation/<decision>.md` | Setup, operations, configuration, and design each carry several questions. |

Rules for any layout:

- Keep the folder flat until a mode holds more than about eight pages. A folder
  named after the source tree mirrors code, not the reader's question.
- Name a page after the task or question it answers. `rotate-a-key.md` routes
  better than `secrets.md` or `module-3.md`.
- Keep existing paths and anchors when a project already publishes docs. Move a
  page only with a redirect or an updated inbound link.
- Let the map list every page by question. A reader finds any page in two links
  or fewer from the map.

## The question stack

| Order | Reader asks | Layer | First content |
| --- | --- | --- | --- |
| 1 | What is this? | Landing page and page top | One sentence with the name, the job, and who it serves |
| 2 | Does it fit my case? | Landing page and page top | Status, constraints, prerequisites, one concrete example |
| 3 | How do I start? | Getting started or how-to | First working command and the output the reader sees |
| 4 | How do I do X? | Task guide | Ordered steps for one goal, happy path first |
| 5 | What is every option? | Reference page | Full table of options, defaults, limits, and errors |
| 6 | Why is it like this? | Explanation page | Decision, constraint, history, and the option that lost |

Order the page and the docs map by this table. When a page opens on step 5 or
on step 1 alone, the reader has to scan past the answer or guess at it.

## The layer rubric

| Check | Pass | Fail |
| --- | --- | --- |
| First layer answers | The top screen says what it is, whether it fits, and the next action | The definition waits below the install steps or an option table |
| One mode per page | The page teaches, guides, lists, or explains | A tutorial ends in a full option table or a history section |
| Label carries the question | A link reads "Every config key" or "Set the timeout" | A link reads "Learn more", "Details", or a file name alone |
| One owner per fact | The definition lives in one place and other pages link to it | Two pages state the default and agree today |
| Safety stays up front | Prerequisites, warnings, and destructive effects sit beside the step | A warning waits behind a link or in a note at the bottom |
| Depth stays shallow | The map reaches any page in two links or fewer | A page needs a third link through a hub page to appear |
| Reference stays whole | The lookup table is complete on the page a reader opens | The table splits across tabs, accordions, or pages by taste |
| Cold reader can act | A new reader names the next action from the first layer alone | The reader has to open a second page to find the first step |

## Patterns

- **Answer, then link, then proof.** State the short answer in the first
  paragraph. Link to the page that holds the full procedure or table. Keep
  probes, measurements, and history in the detail layer.
- **Guide for the common path, reference for every option.** The task guide
  walks the common path with one working example. The reference page holds
  every flag, default, limit, and error. Link both ways with the question.
- **Progressive example.** Start with the smallest example that works. Add one
  capability at a time behind a named heading or on the next page. A reader who
  needs only the first example stops there.
- **Scan, learn, verify.** A feature page opens with what it is and whether it
  ships. The middle teaches the model and the task. The end holds contracts,
  probes, and failures for the reader who audits a claim. Each part stands on its
  own.
- **Map, not dump.** The index routes by reader question. A reader who cannot
  name the topic yet chooses by question and sees the page mode.
- **One fact, one home, links everywhere.** The reference owns the schema. The
  guide applies it and links to the schema. The explanation tells why and links
  to both.

## Anti-patterns

| Pattern | Why it fails | Fix |
| --- | --- | --- |
| Wall of text | The new reader scans for a definition or a first command and gives up | Lead with the one-line answer and headings that state the next question |
| Reference in the tutorial | The reader learns options before the thing works | Move the full table to a reference page and link it by name |
| Mystery link | "Read more" gives no expectation, so the reader cannot skip or choose | Put the destination's question in the link text |
| Hidden prerequisite | The reader starts, fails at the missing permission, and distrusts the guide | Move the prerequisite next to the first step on the first layer |
| Accordion of everything | Folding the only answer adds a click and hides the map | Keep the answer visible and move exhaustive detail to a linked file |
| Duplicate overview | The summary restates the detail page and drifts after the next change | Let the summary point to the owner and carry only what a decision needs |
| Deep tree | The reader clicks through a folder per source module | Group by question and mode, reach any page in two links or fewer |
| Page with two modes | A how-to ends in an explanation, or a reference opens with a tutorial | Split by mode and link both pages from the map |
| All options up front | A one-command quick start becomes a configuration manual | Keep the common path on the first layer and defer the options by name |

## Research notes

Read on 2026-12-19. The patterns above come from three sources and the modes
come from `technical-writing`.

- Jakob Nielsen, "Progressive Disclosure", Nielsen Norman Group, 3 December
  2006, `https://www.nngroup.com/articles/progressive-disclosure/`. The initial
  layer shows the few options most readers need and a secondary layer answers
  on request. The split must match real frequency of use. The path down must be
  obvious, and its label must set an accurate expectation. More than two
  disclosure levels usually lowers usability. The pattern helps novices avoid
  rare options and lets experts skip them.
- Google, "Organizing large documents", Technical Writing Two,
  `https://developers.google.com/tech-writing/two/large-docs`. Outline by what
  the reader needs in order. Give headings task names, and add terms near the
  steps that use them. Break up long prose and long step lists. Start with
  simple examples before advanced ones. Add navigation, a summary, and links to
  deeper resources.
- Sulagna Sasmal, "Progressive Disclosure Is Not What You Think", 21 April 2026,
  `https://sulagnasasmal.github.io/blog/posts/progressive-disclosure-documentation-ux/`.
  Progressive disclosure is a question hierarchy, not a content hierarchy.
  Answer "what is this" in one sentence and "will this work for my case" with
  one example before installation. Hiding content behind a click is progressive
  reveal. Keep warning qualifiers intact at every depth and on every surface
  that states the fact.
