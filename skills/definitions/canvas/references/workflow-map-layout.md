# Workflow map layout

A workflow or architecture map is a `page` canvas with the map kit. Link the
stylesheet in the page head:

```html
<link rel="stylesheet" href="vendor/spectre-map.css">
```

The canvas tool attaches the stylesheet. The kit carries the design tokens, the
semantic tone classes, the layer order, and the component classes.

## Structure

Place these elements as direct children of `.spectre-map`:

- `.map-block` for each outer block. Add `.is-dashed` when the block is a policy
  or exception container. Give each block a `.map-block-label`.
- `.map-subblock` for a dotted inner group. Give each subblock a
  `.map-subblock-label`.
- `.map-node` for each card. Use `.map-node-icon`, `.map-node-text`, `strong`,
  and `small` for the card content.
- `.map-wires` for the connector SVG. Give each path `.map-wire` plus a tone
  class. Add `.is-muted` for a neutral wire and `.is-dashed` for a trace wire.
- `.map-edge` for an edge chip. Place it with its center as `left` and `top`.
- `.map-phases` and `.map-phase` for the phase strip above the map.
- `.map-legend`, `.map-legend-items`, and `.map-legend-swatch` for the legend
  below the map.

Do not nest a node, subblock, or wire inside a block. Nesting creates a new
stacking context and offsets coordinates from the block origin. The kit sets
these layers: block 1, subblock 2, wires 3, node 4, edge chip 5.

## Spacing contract

The kit exposes these variables on `.spectre-map`. Use them to compute card
positions and block sizes.

| Surface | Rule |
| --- | --- |
| Outer block | Top padding 16px, inline padding 20px, bottom padding 24px. |
| Block header | Start content 58px below the block top. Keep a 40px gap between blocks. |
| Dotted subblock | Top padding 10px, inline padding 14px, bottom padding 22px. Start cards 42px below the subblock top. |
| Node card | Block padding 10px, inline padding 12px. |
| Edge chip | Block padding 3px, inline padding 9px. Center the chip with `translate(-50%, -50%)`. |

Set a block height from the header band, the subblock height, and the bottom
padding. Keep a `.map-block-label` and a `.map-subblock-label` on every
container. Use the same header padding on every block. Do not add shadows or
text halos.

## Connector rules

Route connectors on orthogonal channels in empty gaps. Keep each wire at least
20px from an outer block border. Keep a 60px channel between two subblocks and
center a wire in that channel. Attach a wire endpoint to a node edge.

Place an edge chip only where the gap holds the chip width plus 40px. Reserve
16px from each arrowhead or line end. Set the chip center with `left` and `top`.
The kit centers the chip with a transform. Do not place a chip on a block
border or a card corner.

## Tones and legend

Assign one tone class to each semantic category:

| Class | Token | Use |
| --- | --- | --- |
| `.tone-ui` | `--relates` | User interface |
| `.tone-agent` | `--feature` | Agent logic |
| `.tone-policy` | `--constraint` | Policy and recovery |
| `.tone-tool` | `--cortex` | Tool action |
| `.tone-trace` | `--lesson` | Context and trace |
| `.tone-external` | `--shell` | External system |

Apply the tone class to a block, a subblock, a node, a wire, an edge chip, and
the matching legend swatch. Add a legend when color carries meaning.

## Page chrome

Use the shared canvas document shell. The shell keeps the header, takeaway
block, footer, and design tokens consistent. The takeaway block uses
`.summary-takeaway`, `.summary-label` with `.kicker-mark`, and `.summary-text`.

## Check before publish

1. Confirm that every node is a direct child of `.spectre-map`.
2. Confirm that each block has its label and bottom padding.
3. Confirm that each wire keeps its channel clearance.
4. Confirm that each edge chip has clear space on both sides.
5. Confirm that the legend names every tone in the map.
