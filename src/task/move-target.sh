# Moves the main branch to the task's commit; `merge.ts` (`moveBranch`) runs it under the merge lock.
# Arguments: $1 primary checkout, $2 main branch, $3 task branch or commit-ish of the commit, $4 the task's commit,
#   $5 the main branch's commit as the merge read it, $6 exit code `TARGET_MOVED_EXIT`, $7 exit code `CHECKOUT_RESET_EXIT`
#   (both defined in merge.ts, passed in so there is one copy).
# - The main branch no longer an ancestor of $4 (another merge landed meanwhile): exit $6, nothing moved
# - Checked out in a worktree (the primary or another one): fast-forward there, `--autostash` carrying its uncommitted
#   tracked changes over. When they do not apply back (git exits 0, leaving markers and the stash), the checkout is reset
#   to the commit before and the stash popped there, which always applies: exit $7, stdout the conflicting paths
#   NUL-separated, stderr naming branch, checkout, commit and files
# - Else compare-and-swap of the ref; exit 3 when $4 does not descend from $5
# Prints the commit before and `primary`, `checkout` (another worktree) or `ref`.

git -C "$1" merge-base --is-ancestor "refs/heads/$2" "$4" || { echo "$2 moved past the task's base" >&2; exit "$6"; }
list=$(git -C "$1" worktree list --porcelain) || exit
where=$(printf "%s\n" "$list" | awk -v ref="branch refs/heads/$2" \
  '/^worktree /{path=substr($0,10);n++} $0==ref{print (n==1?"primary":"checkout") " " path; exit}')
if test -n "$where"; then
  kind=${where%% *}
  dir=${where#* }
  before=$(git -C "$dir" rev-parse HEAD) && git -C "$dir" merge --ff-only --autostash "$3" >&2 || exit
  files=$(git -C "$dir" diff --name-only --diff-filter=U) || exit
  test -z "$files" && { echo "$before $kind"; exit; }
  git -C "$dir" diff --name-only --diff-filter=U -z && git -C "$dir" reset -q --hard "$before" >&2 && git -C "$dir" stash pop -q --index >&2 || exit
  echo "$2 not moved: its checkout $dir was reset to $before with its uncommitted changes restored, they conflict with $4 on" $files >&2
  exit "$7"
fi
git -C "$1" merge-base --is-ancestor "$5" "$4" || { echo "$4 does not descend from $5" >&2; exit 3; }
git -C "$1" update-ref -m "factory: merge $3" "refs/heads/$2" "$4" "$5" >&2 && echo "$5 ref"
