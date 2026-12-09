# Tool sizes

Characters of `name` + `description` + `JSON.stringify(parameters)` of every tool the factory registers, per role; regenerate with `bun scripts/tool-sizes.ts`.

## Totals

| role | tools | chars |
| --- | --- | --- |
| coder | 7 | 5757 |
| documenter | 7 | 5757 |
| reviewer | 6 | 3281 |
| task-reviewer | 3 | 1469 |
| scout | 4 | 1888 |
| orchestrator | 12 | 9790 |
| architect | 4 | 2231 |
| supervisor | 2 | 9248 |
| factory (task session) | 1 | 1761 |
| factory (not a task session) | 1 | 7667 |

## coder

| tool | chars |
| --- | --- |
| factory | 1761 |
| feedback | 726 |
| map_read | 387 |
| map_write | 930 |
| factory_ask_supervisor | 816 |
| factory_note | 1025 |
| factory_visibility | 112 |

## documenter

| tool | chars |
| --- | --- |
| factory | 1761 |
| feedback | 726 |
| map_read | 387 |
| map_write | 930 |
| factory_ask_supervisor | 816 |
| factory_note | 1025 |
| factory_visibility | 112 |

## reviewer

| tool | chars |
| --- | --- |
| read_diff | 261 |
| scout | 731 |
| feedback | 726 |
| notify_supervisor | 355 |
| submit_verdict | 1096 |
| factory_visibility | 112 |

## task-reviewer

| tool | chars |
| --- | --- |
| read_diff | 261 |
| submit_verdict | 1096 |
| factory_visibility | 112 |

## scout

| tool | chars |
| --- | --- |
| git | 459 |
| map_read | 387 |
| map_write | 930 |
| factory_visibility | 112 |

## orchestrator

| tool | chars |
| --- | --- |
| scout | 731 |
| feedback | 726 |
| contract_write | 801 |
| map_read | 387 |
| map_write | 930 |
| add_task | 2300 |
| change_task | 1327 |
| retry_task | 304 |
| message_task | 411 |
| ask_supervisor | 365 |
| orchestration_done | 1396 |
| factory_visibility | 112 |

## architect

| tool | chars |
| --- | --- |
| map_read | 387 |
| contract_write | 801 |
| architect_done | 931 |
| factory_visibility | 112 |

## supervisor

| tool | chars |
| --- | --- |
| factory | 7667 |
| scout | 1581 |

## factory (task session)

| tool | chars |
| --- | --- |
| factory | 1761 |

## factory (not a task session)

| tool | chars |
| --- | --- |
| factory | 7667 |

Note: `brainstorm` is excluded everywhere: it registers only with a brainstorm store or a marked session.
Note: "not measured" = a visible tool the factory does not register (pi built-ins, pi-lens, other extensions).
