## Totals

| role | tools | chars |
| --- | --- | --- |
| coder | 7 | 6404 |
| documenter | 7 | 6404 |
| reviewer | 6 | 3280 |
| task-reviewer | 3 | 1469 |
| scout | 5 | 2929 |
| orchestrator | 13 | 11232 |
| architect | 4 | 2322 |
| supervisor | 2 | 9198 |
| factory (task session) | 1 | 1761 |
| factory (not a task session) | 1 | 7618 |

## coder

| tool | chars |
| --- | --- |
| factory | 1761 |
| feedback | 726 |
| map_read | 478 |
| map_write | 1486 |
| factory_ask_supervisor | 816 |
| factory_note | 1025 |
| factory_visibility | 112 |

## documenter

| tool | chars |
| --- | --- |
| factory | 1761 |
| feedback | 726 |
| map_read | 478 |
| map_write | 1486 |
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
| git | 417 |
| map_read | 478 |
| map_write | 1486 |
| map_retire | 436 |
| factory_visibility | 112 |

## orchestrator

| tool | chars |
| --- | --- |
| scout | 730 |
| feedback | 726 |
| contract_write | 801 |
| map_read | 478 |
| map_write | 1486 |
| map_retire | 436 |
| add_task | 2480 |
| change_task | 1507 |
| retry_task | 304 |
| message_task | 411 |
| ask_supervisor | 365 |
| orchestration_done | 1396 |
| factory_visibility | 112 |

## architect

| tool | chars |
| --- | --- |
| map_read | 478 |
| contract_write | 801 |
| architect_done | 931 |
| factory_visibility | 112 |

## supervisor

| tool | chars |
| --- | --- |
| factory | 7618 |
| scout | 1580 |

## factory (task session)

| tool | chars |
| --- | --- |
| factory | 1761 |

## factory (not a task session)

| tool | chars |
| --- | --- |
| factory | 7618 |

Note: `brainstorm` is excluded everywhere: it registers only with a brainstorm store or a marked session.
Note: "not measured" = a visible tool the factory does not register (pi built-ins, pi-lens, other extensions).
