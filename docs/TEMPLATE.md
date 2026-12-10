# Documentation contract

Every page under `docs/features/` follows this file. A page that cannot fill a
section says why in one line under that heading. It does not drop the heading.
The structure is the contract: a reader who learned one page can find the same
thing in the next one.

## Why this shape

A reader comes to a feature page in three ways, in this order:

1. **Scan.** Someone checking what Spectre covers reads the frontmatter, the
   one-sentence summary, and the `At a glance` table. Nothing else. Those three
   must answer "what is it, is it built, where does it live" on their own.
2. **Learn.** Someone about to use the feature reads down to `Contract`. The
   sections before it build the mental model in dependency order: problem →
   concept → integration → usage. No section assumes a later one.
3. **Verify.** Someone auditing the claim, or a future maintainer, reads
   `Lifecycle`, `Failure modes`, `Evidence`, and `Gaps`. Every claim there
   carries a probe: a command and its observed output, or a source reference
   that resolves at the pinned version.

That is the progressive-disclosure rule. Each layer is complete at its own
altitude. A reader never needs the layer below to understand the layer above,
and the layer below never repeats what an earlier one already said.

## Frontmatter

```yaml
---
feature: <kebab-case-id>
title: <Human title>
description: <One sentence, <= 140 characters, starts with a verb>
status: built | partial | reserved
owner: <comma-separated source paths, most specific first>
opencode: <OpenCode version the page was verified against, e.g. 2.5.1>
verified: <YYYY-MM-DD of the last evidence run>
issues: <comma-separated GitHub issue numbers, or none>
---
```

`description` is what the index table shows. It states the capability, not the
implementation: "Resolve a profile name to a model at call time", not "A
resolver in tools/definitions/routing/".

## Body

Keep the headings in this order.

```markdown
# <Title>

> <One sentence: what it does and who it is for. This is the scan layer.>

**What you get**

- <Three bullets, each a user-visible outcome, not a file name.>

## At a glance

| | |
| --- | --- |
| Status | built / partial / reserved, and what is missing |
| OpenCode surface | the `ctx.*` domains, hooks, or stores it uses |
| Entry points | the tools, commands, skills, agents, or TUI panels a user touches |
| Configuration | config keys and defaults, or "none" |
| Tests | the test files that gate it |

## 1. Problem

<Why the feature exists. The failure of the world without it. Three to six
sentences. Name the user and the moment. No solution words yet.>

## 2. Mental model

<The smallest set of concepts that makes the rest readable. Define each term
once, in a table when there are three or more. One primary diagram here.>

```mermaid
<the diagram type chosen by the rule below>
```

<Five to ten sentences of prose that read the diagram. Name every edge.>

## 3. How it integrates with OpenCode

<Mandatory. This is the section the audit trusts. State exactly what OpenCode
provides, what Spectre adds, and through which contract. Use the host-source
table. Cite the OpenCode tag pinned in package.json, never dev HEAD.>

| OpenCode contract | What Spectre supplies | Source |
| --- | --- | --- |
| `<ctx.domain.method>` | <the value or hook> | `@opencode/plugin` `v<version>`: <path>:<line> |

<Prose for anything the table cannot say: registration order, lifecycle
ownership, what happens on duplicate ids, what Spectre deliberately does not
override.>

## 4. Using it

<Task-oriented. A user story per subsection, with the exact command, tool call,
or key sequence. Show the happy path first, then the one variation that matters.
No internals.>

## 5. Contract

<The reference layer. One subsection per public entry point: tool, command,
skill, agent, config key, or TUI panel. For each:>

### `<name>`

- **Kind:** tool / command / skill / agent / config / panel
- **Signature:** `<exact TypeScript or schema shape, copied from source>`
- **Parameters / properties:** table of name, type, required, default, meaning
- **Returns / effects:** the output schema or the side effect
- **Errors:** the refusal shapes a caller must handle

## 6. Lifecycle

<When the feature runs, from registration to teardown. One sequence diagram.>

```mermaid
sequenceDiagram
<actors and messages>
```

<Prose for the invariants the diagram does not show: idempotency, retries,
ordering, what state is durable and where.>

## 7. Failure modes

<What breaks, how it surfaces, and what recovers. A table when there are more
than two rows. Every row is something measured or read at source, not guessed.>

## 8. Evidence

<The probe log. Each claim in this page that is not a direct source quote has a
row here. A probe is a command and its observed output, or a test name and what
it asserts. A claim with no probe is a gap in the doc, and says so.>

```sh
<command>
# observed output
```

## 9. Gaps and friction

<Measured deltas against the global architecture: OpenCode's SDK and plugin
contract as the core, Spectre as an extension of it. One row per gap. Every row
links to a GitHub issue opened from this page. `None measured` is a valid
answer and must be the result of the checks in section 8, not silence.>

| Gap | Evidence | Issue |
| --- | --- | --- |
| <what disagrees with the architecture> | <probe or source line> | #<n> |

## 10. References

<Source map, deepest last. Every path is relative to the repository root.
Group by: entry points, internals, tests, upstream OpenCode source at the pin,
related pages.>

- **Entry points:** `path:line`
- **Internals:** `path:line`
- **Tests:** `test/path.ts`
- **Upstream:** `@opencode/plugin` `v<version>` `packages/...:line`
- **Related:** [page](./other.md)
```

## Diagram rule

One primary diagram per page, chosen by what the feature *is*. Do not decorate:
allow a second diagram only when a second question needs it.

| If the feature is... | Use | Answers |
| --- | --- | --- |
| a registry or plug-in surface | `flowchart LR` with a `subgraph` for OpenCode and one for Spectre | what crosses the boundary, in which direction |
| a call across actors over time | `sequenceDiagram` | who calls whom, in what order, what returns |
| a data model with identities | `erDiagram` | entities, keys, cardinality |
| a type-level contract | `classDiagram` | shapes, composition, optionality |
| a lifecycle with distinct states | `stateDiagram-v2` | legal transitions, terminal states |
| a decision with branches and refusals | `flowchart TD` | every exit, including refusals |

Rules for every diagram:

- Label edges with the verb, not "uses". `register(skill)`, `resolve(profile)`,
  `refuse(no execute)`.
- A node named after a host API keeps its exact spelling (`ctx.tool.transform`).
- Every diagram has a caption line in the fence: ```` ```mermaid Architecture ````.
- If a diagram cannot be rendered by `pele` (`bun -e` probe in Evidence), it is
  wrong for this page. Prefer the smaller diagram that renders.

## Evidence rule

A claim is admissible only with one of:

1. **A probe:** a command whose observed output is pasted, with the date it ran.
2. **A source line:** `path:line` at a tag that resolves, either this repository
   at `HEAD` or OpenCode at the pin in `package.json`.
3. **A test:** a test name and the assertion it makes.

Anything else is a guess. A guess is allowed in `Problem` and `Mental model`
(they are design prose), never in `How it integrates`, `Contract`, `Lifecycle`,
`Failure modes`, or `Gaps`. Gaps are opened as GitHub issues with the probe in
the issue body, and the issue number goes in the frontmatter and the table.

## Writing rules

- Second person for tasks, third person for mechanics. No "we".
- One idea per paragraph, first sentence carries it.
- Tables for anything with three or more parallel rows.
- Code fences carry a language and, for shell, the command only.
- Link to an existing doc instead of restating it. The page owns its feature and
  nothing else.
- Keep the whole page under 400 lines. Move exhaustive tables into
  `docs/features/<id>.references.md` and link them from `References`.
