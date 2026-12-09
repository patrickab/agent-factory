# Tool sizes

Characters of `name` + `description` + `JSON.stringify(parameters)` of every tool the factory registers, per role; regenerate with `bun scripts/tool-sizes.ts`.

## Totals

| role | tools | chars |
| --- | --- | --- |
| coder | 7 | 6116 |
| documenter | 7 | 6116 |
| reviewer | 6 | 3103 |
| task-reviewer | 3 | 1292 |
| scout | 5 | 2675 |
| orchestrator | 14 | 12541 |
| architect | 4 | 2132 |
| supervisor | 2 | 19545 |
| factory (task session) | 1 | 1688 |
| factory (not a task session) | 1 | 17965 |

## coder

| tool | chars |
| --- | --- |
| factory | 1688 |
| feedback | 726 |
| map_read | 421 |
| map_write | 1328 |
| factory_ask_supervisor | 816 |
| factory_note | 1025 |
| factory_visibility | 112 |

## documenter

| tool | chars |
| --- | --- |
| factory | 1688 |
| feedback | 726 |
| map_read | 421 |
| map_write | 1328 |
| factory_ask_supervisor | 816 |
| factory_note | 1025 |
| factory_visibility | 112 |

## reviewer

| tool | chars |
| --- | --- |
| read_diff | 261 |
| scout | 730 |
| feedback | 726 |
| notify_supervisor | 355 |
| submit_verdict | 919 |
| factory_visibility | 112 |

## task-reviewer

| tool | chars |
| --- | --- |
| read_diff | 261 |
| submit_verdict | 919 |
| factory_visibility | 112 |

## scout

| tool | chars |
| --- | --- |
| git | 417 |
| map_read | 421 |
| map_write | 1328 |
| map_retire | 397 |
| factory_visibility | 112 |

## orchestrator

| tool | chars |
| --- | --- |
| scout | 730 |
| feedback | 726 |
| contract_write | 668 |
| map_read | 421 |
| map_write | 1328 |
| map_retire | 397 |
| add_task | 3432 |
| change_task | 2269 |
| retry_task | 304 |
| message_task | 411 |
| order_wave | 600 |
| ask_supervisor | 365 |
| orchestration_done | 778 |
| factory_visibility | 112 |

## architect

| tool | chars |
| --- | --- |
| map_read | 421 |
| contract_write | 668 |
| architect_done | 931 |
| factory_visibility | 112 |

## supervisor

| tool | chars |
| --- | --- |
| factory | 17965 |
| scout | 1580 |

## factory (task session)

| tool | chars |
| --- | --- |
| factory | 1688 |

## factory (not a task session)

| tool | chars |
| --- | --- |
| factory | 17965 |

Note: `brainstorm` is excluded everywhere: it registers only with a brainstorm store or a marked session.
Note: "not measured" = a visible tool the factory does not register (pi built-ins, pi-lens, other extensions).
