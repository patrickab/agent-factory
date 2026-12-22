# `VIEWS.md`

The view contract: agent text, FactoryCard shape, notices, wave table, Pi card/widget/tree/agents-table grid, details.

Specifies the three forms of every event (full JSON view, agent's text via cardText, card for people), the FactoryCard interface and kinds/tones, the lean plan landing card, lean wave notices, blocked-task notices, the per-wave agent table, the Pi widget grid and its tree rows (including the `workspace` row of `Now`), the detail windows, the waves.list view data (including `workspaces`) and the sample script. Update only when a view concept changes.

Consumes:
- src/views/cards.ts
- src/views/plan-card.ts
- src/views/view-rows.ts
- src/views/tree-input.ts
- src/views/task-detail.ts
- src/pi/cards-tui.ts
- src/notify/notify.ts
- src/agents/session-figures.ts (isProbe)
- contract agent-table (the wave table's figures)
- contract workspaces

Provides:
- FactoryCard field contract (v: 1)
- Notice contents: wave notice, blocked-task notice and its grouping
- Widget/tree/agents column and row-id rules
- Workspace tree row: kind workspace in Now, marks (attention on conflict or a refused land until the next land overwrites lastLand; a sync does not clear it), cost outside header.cost
- waves.list `workspaces` field
- The wave table's contents, probes column, estimates, keeping and readers (waves.table only)
- Details: the reviewer's detail lists each review's findings and UI checks

Invariants:
- Card cost is cents; answers' costs are dollars unrounded
- No field undefined, no list empty: a card survives JSON

## Directory

- [`.`](../module-map.md)
