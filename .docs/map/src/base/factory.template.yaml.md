# `src/base/factory.template.yaml`

The shipped factory.yaml template, commented on hooks, gates, test-selecting task gates and the review preview.

Template for a repository's factory.yaml: empty `hooks.after_create`/`after_merge`, `gates`, `task_gates`, `merge_gates`, with comments explaining when each runs, the gate exit-code contract, gate/test slot environment variables and that packages come only from after_create. It documents the task gate variables and the selection line, shows two commented-out worked task gates and a commented `review_preview` example with one line of guidance per field. `draft.ts` copies it and fills the empty gates lines.

Consumes:
- contract task-gate-env (FACTORY_BASE, FACTORY_CHANGED, selection line)
- contract repo-map-affected-tests (the `repo-map affected-tests` command its first example calls)
- contract review-preview (the review_preview fields and the start/stop guarantees)

Provides:
- the text `initDraft` hands out as a draft factory.yaml
- a worked task gate for runners without a related mode (bun test, pytest variant): runs repo-map's selection, everything on `all`, repo-map failure or unset variables, nothing on an empty answer, printing the factory-tests line
- a worked vitest task gate passing the lines of $FACTORY_CHANGED to `vitest related --run`
- a commented review_preview example: start, stop, user_visible, ready_timeout_s (default 300)

Invariants:
- `gates: []` and `merge_gates: []` must stay whole lines of exactly that form: draft.ts fill() matches them by regex
- Keys must stay within config.ts KNOWN_KEYS/KNOWN_HOOKS
- The worked examples and the review_preview example stay commented out: the draft must parse with empty gate lists and no preview

Facts:
- Gate exit 75 means the environment is broken and the task blocks as `infra`
- Documents FACTORY_GATE_SLOTS, FACTORY_SLOTS, FACTORY_TEST_JOBS and FACTORY_PI_SLOTS defaults
- The bun example counts total test files with `git ls-files '*.test.ts'`; a selection outside that pattern can exceed the total and the line is then ignored

## Directory

- [`src/base/`](../base.md)
