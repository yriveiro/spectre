# Spectre documentation

Spectre is a coding agent delivered as an OpenCode plugin. This directory
documents what it supports, how each feature meets OpenCode, and where the
extension and the host disagree.

## Read in this order

| Layer | Page | Answers |
| --- | --- | --- |
| 1 | [Architecture](./ARCHITECTURE.md) | what OpenCode owns, what Spectre adds, and the boundary between them |
| 2 | [Documentation contract](./TEMPLATE.md) | the shape every feature page follows, and the evidence rule |
| 3 | [Feature catalog](./features/README.md) | every feature, its status, and its one-line purpose |
| 4 | `features/<id>.md` | one capability in depth, with diagrams, contracts, probes, and gaps |

## The layers of a feature page

Every page discloses in the same three layers, so a reader can stop at the layer
that answers the question:

1. **Scan.** Frontmatter, the one-sentence summary, and `At a glance` answer what
   the feature is, whether it ships, and where it lives.
2. **Learn.** `Problem`, `Mental model`, `How it integrates with OpenCode`,
   `Using it`, and `Contract` build the model in dependency order.
3. **Verify.** `Lifecycle`, `Failure modes`, `Evidence`, `Gaps and friction`, and
   `References` carry the probes behind every claim.

A reader who stops after layer 2 never needs layer 3 to act. A reader who audits
layer 3 finds the command that produced each claim.

## Evidence

The documentation set has one gate:

```sh
bun run docs.check
```

It checks frontmatter fields, heading order, Mermaid rendering through `pele`,
every `path:line` reference, the cited bytes of every OpenCode reference against
`docs/citations.lock.json`, the page length, and the repository's own prose
rules. It exits non-zero on a failure, so a page that cannot pass does not land.

## Where the gaps go

A feature page records a measured disagreement with the architecture in
`Gaps and friction`, with a probe. The same gap becomes a GitHub issue, and the
page links the issue number. A gap without a probe stays out of both.

## Related

- [Repository README](../README.md) installs the plugin and describes the layout.
- [`features/`](../features) holds design notes for work in progress. It is not
  the reference documentation. When the two disagree, the code and
  `docs/features/` win.
- [`AGENTS.md`](../AGENTS.md) holds the working rules for changing this
  repository.
