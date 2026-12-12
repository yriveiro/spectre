---
feature: configuration-references
title: Configuration reference tables
description: List the seven default profiles and every profile key, with the effort and the agent each one uses.
status: built
owner: tools/definitions/routing/types.ts, spectre.default.json
opencode: 2.5.1
verified: 2026-12-08
issues: none
---

# Configuration reference tables

> Hold the exhaustive tables that [configuration.md](./configuration.md) links, so the feature page stays at reading length.

**What you get**

- The six keys a profile may state, with the type each one takes.
- The seven default profiles, their effort, and the agent each one runs under.
- The starter set a new repository receives.

## At a glance

| | |
| --- | --- |
| Status | built |
| OpenCode surface | none. This page states the shape of a config file, and it calls no `ctx` domain |
| Entry points | the `profiles` block of `spectre.json`, and `spectre.default.json` |
| Configuration | the profile shape and the seven defaults |
| Tests | `test/routing/check.test.ts`, `test/routing/load.test.ts` |

## 1. Problem

The feature page has to stay short, and a reader still needs every key. This page holds the two tables that a reader consults rather than reads.

## 2. Mental model

The terms are defined in [configuration.md](./configuration.md). This page adds no concept, and it only expands a table.

## 3. How it integrates with OpenCode

None. A profile table describes a file, and no host contract is involved.

## 4. Using it

Read the `profiles` table below before you write a profile. Read the default table before you rely on a profile that your file does not name.

## 5. Contract

### Profile keys

Every key is optional ([types.ts](tools/definitions/routing/types.ts:24)).

| Key | Type | Meaning |
| --- | --- | --- |
| `effort` | `string` | The thinking rung this task needs, as a name the catalogue declares. |
| `model` | `string \| string[]` | A pin, or several in preference order. It wins over `effort`. |
| `crosscheck` | `{ effort?: string, model?: string \| string[] }` | The second opinion, as a requirement or a pin. |
| `match` | `string` | The routing surface, in the words a prompt would carry. |
| `why` | `string` | The rationale for the human. The resolver never reads it. |
| `agent` | `string` | The agent the run happens under. It must be an id in `agentIds`. |

### Default profiles

The seven entries of `DEFAULT_PROFILES` ([types.ts](tools/definitions/routing/types.ts:225)). Each one carries a `match` line and a `why` line for the page to show.

| Profile | Effort | Agent | Second opinion |
| --- | --- | --- | --- |
| `mechanical` | `low` | `operator` | none |
| `search` | `medium` | `operator` | none |
| `worker` | `medium` | `operator` | `medium` |
| `judgment` | `high` | `spectre` | `high` |
| `thinking` | `xhigh` | `spectre` | `xhigh` |
| `deep` | `max` | `spectre` | `max` |
| `refactor` | `high` | `spectre` | `max` |

An omitted `agent` resolves through `defaultAgentFor`, which sends the three operator profiles to `operator` and the rest to `spectre` ([types.ts](tools/definitions/routing/types.ts:219)).

### Starter set

`spectre.default.json` states one provider, three aliases, a `priority` list, a `crosscheck` list, and the same seven profile names with its own efforts ([spectre.default.json](spectre.default.json:1)). The setup path writes those values as the repository's `spectre.json` when a user answers `accepted` ([index.ts](tools/definitions/routing/service.ts:184)).

## 6. Lifecycle

None. These tables are read from source, and they change only when `types.ts` or `spectre.default.json` changes.

## 7. Failure modes

None of its own. A profile that breaks the shape of a key is a decode problem, and the main page lists the message.

## 8. Evidence

The probes behind the effort and agent columns are in [configuration.md](./configuration.md) section 8. The default-profile probe prints the seven names, then one effort and one agent per name.

## 9. Gaps and friction

None measured for this page. The main page carries every gap.

## 10. References

- **Entry points:** `spectre.default.json:1`, `spectre.json:1`
- **Internals:** `tools/definitions/routing/types.ts:24` (profile shape), `tools/definitions/routing/types.ts:225` (`DEFAULT_PROFILES`), `tools/definitions/routing/types.ts:219` (`defaultAgentFor`), `tools/definitions/routing/service.ts:184` (the starter write)
- **Tests:** `test/routing/check.test.ts`, `test/routing/load.test.ts`
- **Related:** [configuration.md](./configuration.md), [Architecture](../ARCHITECTURE.md)
