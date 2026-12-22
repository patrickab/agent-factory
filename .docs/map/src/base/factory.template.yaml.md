# `src/base/factory.template.yaml`

The shipped factory.yaml template, commented on hooks, gates, task gates, the review preview and repo settings.

Template for a repository's factory.yaml: empty `hooks.after_create`/`after_merge`, `gates`, `task_gates`, `merge_gates`, with comments explaining when each runs, the gate exit-code contract, gate/test slot environment variables and that packages come only from after_create. It documents the task gate variables and the selection line, shows two commented-out worked task gates, a commented `review_preview` example and a commented `settings` example. `draft.ts` copies it and fills the empty gates lines.

Consumes:
- contract task-gate-env (FACTORY_BASE, FACTORY_CHANGED, selection line)
- contract repo-map-affected-tests (the `repo-map affected-tests` command its first example calls)
- contract review-preview (the review_preview fields and the start/stop guarantees)
- contract factory-yaml-settings (the settings keys and where they are read)

Provides:
- the text `initDraft` hands out as a draft factory.yaml
- a worked task gate for runners without a related mode (bun test, pytest variant)
- a worked vitest task gate passing the lines of $FACTORY_CHANGED to `vitest related --run`
- a commented review_preview example: start, stop, user_visible, ready_timeout_s (default 300)
- a commented settings example: maxRounds, models, roles, outputReportTokens, outputStopTokens, fixMinors, preview, workspaceIdleDays, read only from the default branch's tip

Invariants:
- `gates: []` and `merge_gates: []` must stay whole lines of exactly that form: draft.ts fill() matches them by regex
- Keys must stay within config.ts KNOWN_KEYS/KNOWN_HOOKS
- The worked examples, review_preview and settings examples stay commented out: the draft must parse with empty gate lists, no preview and no settings

Facts:
- Gate exit 75 means the environment is broken and the task blocks as `infra`
- Documents FACTORY_GATE_SLOTS, FACTORY_SLOTS, FACTORY_TEST_JOBS and FACTORY_PI_SLOTS defaults

## Directory

- [`src/base/`](../base.md)
