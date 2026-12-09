# Tool sizes

Characters of `name` + `description` + `JSON.stringify(parameters)` of every tool the factory registers, per role; regenerate with `bun scripts/tool-sizes.ts`.

## Totals

| role | tools | chars |
| --- | --- | --- |
| coder | 7 | 5662 |
| documenter | 7 | 5662 |
| fast-coder | 7 | 5662 |
| fast-documenter | 7 | 5662 |
| reviewer | 7 | 3871 |
| task-reviewer | 3 | 1292 |
| scout | 6 | 3272 |
| orchestrator | 15 | 13138 |
| architect | 4 | 2132 |
| supervisor | 2 | 19920 |
| factory (task session) | 1 | 1688 |
| factory (not a task session) | 1 | 18340 |

## coder

| tool | chars |
| --- | --- |
| factory | 1688 |
| feedback | 726 |
| map_read | 421 |
| map_write | 874 |
| factory_ask_supervisor | 816 |
| factory_note | 1025 |
| factory_visibility | 112 |

## documenter

| tool | chars |
| --- | --- |
| factory | 1688 |
| feedback | 726 |
| map_read | 421 |
| map_write | 874 |
| factory_ask_supervisor | 816 |
| factory_note | 1025 |
| factory_visibility | 112 |

## fast-coder

| tool | chars |
| --- | --- |
| factory | 1688 |
| feedback | 726 |
| map_read | 421 |
| map_write | 874 |
| factory_ask_supervisor | 816 |
| factory_note | 1025 |
| factory_visibility | 112 |

## fast-documenter

| tool | chars |
| --- | --- |
| factory | 1688 |
| feedback | 726 |
| map_read | 421 |
| map_write | 874 |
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
| start_fix | 768 |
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
| map_write | 874 |
| map_retire | 397 |
| module_map_write | 1051 |
| factory_visibility | 112 |

## orchestrator

| tool | chars |
| --- | --- |
| scout | 730 |
| feedback | 726 |
| contract_write | 668 |
| map_read | 421 |
| map_write | 874 |
| map_retire | 397 |
| module_map_write | 1051 |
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
| factory | 18340 |
| scout | 1580 |

## factory (task session)

| tool | chars |
| --- | --- |
| factory | 1688 |

## factory (not a task session)

| tool | chars |
| --- | --- |
| factory | 18340 |

Note: `brainstorm` is excluded everywhere: it registers only with a brainstorm store or a marked session.
Note: "not measured" = a visible tool the factory does not register (pi built-ins, pi-lens, other extensions).
