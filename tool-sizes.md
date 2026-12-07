# Tool sizes

Characters of `name` + `description` + `JSON.stringify(parameters)` of every tool the factory registers, per role; regenerate with `bun scripts/tool-sizes.ts`.

## Summary

| role | tools | before (chars) | after (chars) |
| --- | --- | --- | --- |
| coder | 7 | 14150 | |
| documenter | 7 | 14150 | |
| fast-coder | 7 | 14150 | |
| fast-documenter | 7 | 14150 | |
| reviewer | 7 | 3927 | |
| task-reviewer | 3 | 1238 | |
| scout | 6 | 3083 | |
| orchestrator | 15 | 14924 | |
| planner | 6 | 8413 | |
| architect | 4 | 2004 | |
| supervisor | 2 | 47088 | |

## `factory` alone

| variant | before (chars) | after (chars) |
| --- | --- | --- |
| factory (task session) | 10459 | |
| factory (not a task session) | 45317 | |

## Per tool (before)

### coder

| tool | chars |
| --- | --- |
| factory | 10459 |
| feedback | 703 |
| map_read | 421 |
| map_write | 773 |
| factory_ask_supervisor | 826 |
| factory_note | 856 |
| factory_visibility | 112 |

### documenter

| tool | chars |
| --- | --- |
| factory | 10459 |
| feedback | 703 |
| map_read | 421 |
| map_write | 773 |
| factory_ask_supervisor | 826 |
| factory_note | 856 |
| factory_visibility | 112 |

### fast-coder

| tool | chars |
| --- | --- |
| factory | 10459 |
| feedback | 703 |
| map_read | 421 |
| map_write | 773 |
| factory_ask_supervisor | 826 |
| factory_note | 856 |
| factory_visibility | 112 |

### fast-documenter

| tool | chars |
| --- | --- |
| factory | 10459 |
| feedback | 703 |
| map_read | 421 |
| map_write | 773 |
| factory_ask_supervisor | 826 |
| factory_note | 856 |
| factory_visibility | 112 |

### reviewer

| tool | chars |
| --- | --- |
| read_diff | 261 |
| scout | 794 |
| feedback | 703 |
| notify_supervisor | 370 |
| start_fix | 822 |
| submit_verdict | 865 |
| factory_visibility | 112 |

### task-reviewer

| tool | chars |
| --- | --- |
| read_diff | 261 |
| submit_verdict | 865 |
| factory_visibility | 112 |

### scout

| tool | chars |
| --- | --- |
| git | 417 |
| map_read | 421 |
| map_write | 773 |
| map_retire | 341 |
| module_map_write | 1019 |
| factory_visibility | 112 |

### orchestrator

| tool | chars |
| --- | --- |
| scout | 794 |
| feedback | 703 |
| contract_write | 758 |
| map_read | 421 |
| map_write | 773 |
| map_retire | 341 |
| module_map_write | 1019 |
| add_task | 4342 |
| change_task | 3025 |
| retry_task | 304 |
| message_task | 411 |
| order_wave | 609 |
| ask_supervisor | 499 |
| orchestration_done | 813 |
| factory_visibility | 112 |

### planner

| tool | chars |
| --- | --- |
| scout | 794 |
| map_read | 421 |
| map_move | 438 |
| map_retire | 341 |
| plan_done | 6307 |
| factory_visibility | 112 |

### architect

| tool | chars |
| --- | --- |
| map_read | 421 |
| contract_write | 758 |
| architect_done | 713 |
| factory_visibility | 112 |

### supervisor

| tool | chars |
| --- | --- |
| factory | 45317 |
| scout | 1771 |

### factory (task session)

| tool | chars |
| --- | --- |
| factory | 10459 |

### factory (not a task session)

| tool | chars |
| --- | --- |
| factory | 45317 |


## Notes

- `brainstorm` is excluded everywhere: it registers only with a brainstorm store or a marked session
- Not measured: visible tools the factory does not register (pi built-ins, pi-lens, other extensions); the stand-in pi loads none, so they do not appear in the tables
