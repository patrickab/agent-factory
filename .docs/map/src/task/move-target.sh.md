# `src/task/move-target.sh`

Shell program that moves a target branch to a task's commit under the merge lock (fast-forward or compare-and-swap).

Run by `moveBranch` in merge.ts as `flock ... sh move-target.sh <primary> <branch> <name> <commit> <before> <moved-exit> <reset-exit>`. Refuses (exit $6) when the branch is no longer an ancestor of the commit. When the branch is checked out in a worktree it fast-forwards there with --autostash; uncommitted changes that do not apply back leave the checkout reset to the commit before with the changes restored (exit $7, conflicting paths NUL-separated on stdout). Otherwise a compare-and-swap `update-ref` (exit 3 when the commit does not descend from $5). Prints the commit before and `primary`, `checkout` or `ref`.

Consumes:
- git in the primary checkout
- exit codes TARGET_MOVED_EXIT and CHECKOUT_RESET_EXIT passed from merge.ts

Provides:
- stdout `<before-commit> primary|checkout|ref` on success
- exit codes 4 (moved past base) and 5 (checkout reset) as passed in

Invariants:
- Exit codes are passed as arguments so merge.ts is their only definition
- A conflicting autostash never leaves a half-merged checkout and no stash entry

Facts:
- Located beside merge.ts via import.meta.dirname; a release must ship it with merge.ts

## Directory

- [`src/task/`](../task.md)
