# `VIEWS.md`

The view contract: agent text, FactoryCard shape, notices, wave table, Pi card/widget/tree/agents-table grid, details.

Specifies the three forms of every event (full JSON view, agent's text via cardText, card for people), the FactoryCard interface and kinds/tones, the lean plan landing card (counts, owner-notes path, plans.report for details), lean wave notices (status row, changed tasks, scouts by id and state), blocked-task notices (10-line excerpt, session file as log, grouping under BLOCK_GROUP_WINDOW), the per-wave agent table (one row per agent, role and flow figures, probes apart from failed calls, estimates, kept when the wave ends, read only through waves.table), the Pi widget grid, the detail windows (the reviewer's shows findings and UI checks), the waves.list view data and the sample script. Update only when a view concept changes.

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

Provides:
- FactoryCard field contract (v: 1)
- Notice contents: wave notice, blocked-task notice and its grouping
- Widget/tree/agents column and row-id rules
- The wave table's contents, probes column, estimates, keeping and readers (waves.table only)
- Details: the reviewer's detail lists each review's findings and UI checks (result, screenshot path of a failed one)

Invariants:
- Card cost is cents; answers' costs are dollars unrounded
- No field undefined, no list empty: a card survives JSON

## Directory

- [`.`](../module-map.md)
