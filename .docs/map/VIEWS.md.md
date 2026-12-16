# `VIEWS.md`

The view contract: agent text, FactoryCard shape, wave table, Pi card/widget/tree/agents-table grid, details.

Specifies the three forms of every event (full JSON view, agent's text via cardText, card for people), the FactoryCard interface and kinds/tones, the plan card, the per-wave agent table (one row per agent, role and flow figures, estimates, kept when the wave ends, read only through waves.table), the Pi widget grid (Now/Plans/History groups, Agents section, mouse, details windows), the waves.list view data and the sample script. Update only when a view concept changes.

Consumes:
- src/views/cards.ts
- src/views/view-rows.ts
- src/views/tree-input.ts
- src/pi/cards-tui.ts
- contract agent-table (the wave table's figures)

Provides:
- FactoryCard field contract (v: 1)
- Widget/tree/agents column and row-id rules
- The wave table's contents, estimates, keeping and readers (waves.table only; in no brief, notice or listing)

Invariants:
- Card cost is cents; answers' costs are dollars unrounded
- No field undefined, no list empty: a card survives JSON

## Directory

- [`.`](../module-map.md)
