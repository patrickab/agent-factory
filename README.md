# agent-factory

Background coding for agents. A **task** is one request in its own git worktree and branch: a coder agent (Pi) works in rounds, gates check them, and a passed round lands on the target branch. A **wave** is a planned set of tasks on a branch of its own: each task is reviewed, then how they fit together, and the wave lands as a whole. Agents and hosts reach one core (`src/core.ts`) through the CLI `factory` and the Pi extension. State is plain files; no daemon.

## Concepts

| Term | Meaning |
|---|---|
| **task** | One request, worktree and branch, driven by a detached runner; role `coder` (default) or `documenter`; outside a wave it merges when its agent ends, unreviewed |
| **round** | A coder turn; in a wave, then gates and the reviewer; a failed round returns to the coder, up to `maxRounds`; `outputStopTokens` ends it `blocked` |
| **gates** | The target's `factory.yaml` commands that must pass on exactly the tree that lands |
| **wave** | Tasks on the branch `<target>-<tag with / as ->`, started by `after`, reviewed and landed by the runner as one commit, task commits under `refs/factory/waves/<tag>-<id>`; a `goal` wave gets an orchestrator writing its tasks |
| **plan, specification** | A plan is approved in the brainstorm; each specification is one wave's goal, built on the plan's central branch. A multi-repository plan lands once every specification is merged, in builds-on order; a failure stops the rest with a notice |
| **dependency** | A (repository, merged commit) a wave builds on, read-only at `.deps/<repo dir name>` |
| **point** | Something noted that no round acted on, `open` or `closed`, kept in the brainstorm |
| **contract** | Facts a wave's tasks work by, in the plan's store; architect and orchestrators write them, the supervisor changes them, a change reaches each wave listing it |
| **map** | The repository's directory overviews and per-file notes (unexplored, stale, check or current), written by scouts, coders and documenters, read with `map_read` |
| **scout** | A read-only agent answering a concern from the map and code |
| **card** | The readable form of an event (`VIEWS.md`) |
| **release** | The factory's code as one landed commit; `bun run promote` moves the current one, `bun run rollback` the previous |
| **thread** | An agent run in the t3 engine: a read-only role child, or a coder or documenter |

## Invariants every step keeps

- Nothing reaches a target but a commit rebased onto it that passed the gates on exactly that tree; a target only fast-forwards
- Whoever approves a change did not write it; a reviewer never edits
- A wave never waits silently: a resting stage says why
- Every notice is delivered once per key, across restarts; a changed state is a new key; it starts the supervisor's turn only when a plan is done, something failed or an agent addresses it
- Interrupted work is retried once, then goes to the supervisor

## Lifecycles

- **Task**: `running` → `reviewing` (a wave's task only) → `merging` → `done`; rests in `waiting_answer` or `blocked`; or `cancelled`
- **Wave**: `queued` → `orchestrating` → `building` → `reviewing` → `merging` → `merged`; or `blocked` (`conflict`, `gates`, `dirty`, `infra`, `review_failed`, `rejected`), or `cancelled`
- **Plan**: `declared` → waves merge → (`minors_declared`: a wave for the open minor points) → `landed`, or `landing_failed` (a fix wave, then landing again)

| Who | Decides |
|---|---|
| owner | the brainstorm: ideas, questions, decisions, specifications; approves a plan |
| supervisor | declares and corrects waves, answers questions, changes contracts, retries, approves, cancels; each a recorded decision |
| architect | the contracts between a plan's specifications, when the plan asks for it |
| orchestrator | a goal wave's tasks and contracts; answers coders; re-plans on coders' handoffs; rules on a block or rejection, twice, then the supervisor |
| coder, documenter | the change; may ask and leave notes |
| reviewer | approves or rejects; blocker and major findings start the next round or a `fix:` task |
| factory | everything state decides: when a task or wave starts, merges and lands, where a notice goes |

## Target sync

A commit reaches every branch forked from it: each branch merges its source (target → plan central → wave branch → task worktree; a lone task its `mainBranch`), as recorded. A task never merges the target directly, so its diff stays its own.

- **Gate first**: a target commit syncs once its `targetGate` proof is green; a failing proof is told once. Central and wave tips merge ungated
- **Turn boundaries**: a coder merges at turn ends, never mid-tool; uncommitted work is kept, conflicts leave markers
- **Landing**: a `keepCommits` merge; uncommitted files in the owner's main checkout make it wait, told once per central tip

## The supervisor's loop

1. Declare the whole plan: approve its brainstorm plan record (one wave per specification), else `waves.start` per wave with `after`; settle shared interfaces in contracts
2. Wait: notices arrive by themselves in Pi, else `tasks.wait`
3. Decide from the view's `next:` line: answer, correct the plan, retry after fixing the cause, or cancel; then wait
4. At landing read the plan's card, then `plans.report`

## `factory.yaml`

The repository's contract with the factory, read from a target-branch commit. Example: `src/base/factory.template.yaml`.

| Key | What |
|---|---|
| `hooks.after_create` | argv lists run in every new worktree (install packages here) |
| `hooks.after_merge` | run in the primary checkout after a merge changing a lockfile |
| `hooks.after_land` | run once per landing, detached, in the primary checkout; env `FACTORY_REPO`, `FACTORY_BRANCH`, `FACTORY_COMMIT`, `FACTORY_PLAN` |
| `gates` | fast checks (types, lint): after every coder turn of a wave's task and every task's merge |
| `task_gates` | optional: extra commands at every task's merge, after `gates` (tests it reaches) |
| `gates_at_task_merge` | `false`: a wave task's merge runs `task_gates` only; rounds, lone tasks and `merge_gates` unchanged (default `true`) |
| `merge_gates` | every check and suite: once per wave at its review (default: `gates`) |
| `protected` | globs the coder must not touch (default `.factory/**`) |
| `push` | push a landed target upstream (default `true`) |
| `render_map` | a landing first commits the changed rendered map; never blocks (default `true`) |
| `review_preview`, `preview` | the app a reviewer checks live (below); clients only |

Other keys are refused by name. A gate step exits 0 to pass, 75 for a broken environment, else fails; a failed step reruns once, passing then is `flaky`.

Task gate runs get `FACTORY_BASE` and `FACTORY_CHANGED` (a file of changed paths); both or neither. Every other gate run runs the whole suite.

`review_preview` (`start`, `stop`: argv; `user_visible`: globs; `ready_timeout_s`: 300) runs in the reviewer's slot (env `FACTORY_TASK_ID`) while a task changing a `user_visible` path is reviewed. `start` exits 0 once the app serves, its URL (the browser's only origin) last on stdout, writing only git-ignored paths; an idempotent `stop` follows every `start`.

## Install

```bash
git clone https://github.com/patrickab/agent-factory
cd agent-factory
bun install
pi install "$PWD"   # Pi loads the extension from this clone
bun run promote     # the first release; again to run later landings
ln -s ~/.pi/agent/factory/releases/current/src/cli.ts ~/.local/bin/factory
```

- On PATH: `pi`, `git`, `bun`, `sh`, `awk`, `flock`, `sleep`; optional `systemd-run`, `memory-store`, `agent-worktree`; Linux
- Engine: `engine: { url, token }` in `<home>/agents.yaml` serves the tool server and supervisor threads; with `agents: true` agents are t3 threads, else (or unreachable) on Pi. The factory never starts the engine
- The target branch needs a committed `factory.yaml` (`/factory init` drafts one)

## Where state lives

`<agent dir>` is `PI_CODING_AGENT_DIR` (default `~/.pi/agent`), the factory home `<agent dir>/factory/`, the memory-store root `MEMORY_STORE_ROOT` (default `~/.pi/memory_store`).

| Where | What |
|---|---|
| `<home>/tasks/` | per task record, runner log, lock, inbox |
| `<home>/waves/` | per wave a link to its home, lock, log; `index/` |
| `<home>/threads/<engine session id>.json` | a thread's record |
| `<home>/tool-server/` | the tool server's state: `port`, `supervisor-port`, `state.json`, `supervisor-state.json` |
| `<home>/supervisors/<engine session id>.json` | a bound supervisor thread |
| `<home>/agents/<caller>.jsonl` | per agent launch, per task, wave, plan store or session; a session dir holds `system-prompt.md`, `contexts/` |
| `<home>/agents.yaml` | per-machine `agents` override (below) |
| `<home>/releases/<commit>/`, `releases/current` | releases; current and previous |
| `<root>/<repo>/` (map store) | its map |
| `<root>/<repo>/<plan>/owner-notes.md` | owner notes, appended once per wave at landing |
| `<root>/<repo>/<plan>/run/` | `plan.jsonl`, `plan.fold`, `contract/`, `report.md` |
| `<root>/<repo>/<plan>/run/waves/<tag>/<id 8>/` | a wave's home: `wave.jsonl`, `.fold`, `orchestrator/`, `reviews/`, `sessions/`, `suite-output.log` |
| repository git dir | `factory-merge.lock`, `factory-merge-pool/` (the merge queue); refs `refs/factory/{waves,scouts,plans}/...` |
| `<repo>/../worktrees/<repo>/` | worktrees of pi-slots, gate proofs, plans' central branches |

`defaults.yaml`'s `agents` sets the extensions every factory pi loads and per role the extension tools, hidden tools and prompt fragments; `<home>/agents.yaml` replaces each key it sets whole.

Role files `roles/<role>.role.md` hold a reading role's fixed prompt (Pi and threads share it), its built-in tools (`read`, `grep`, `find`, `ls`: the read-only guard), its served `factory` tools and its `handoff` schema (a thread's typed result).

The **tool server** (one per machine, started on demand, port in `<home>/tool-server/port`) serves a run's token only its granted tools, each call in a child `src/agent-call.ts`. Orchestrator and coder threads resume across turns; others end revoked.

**Coder threads** (`engine.agents` true; the Pi path is otherwise unchanged):
- `roles/coder.role.md` is the coder's and documenter's prompt, built-in and served tools (no `handoff`, no factory Pi extension)
- Harness per tier: `harnesses` in `agents.yaml` (tier → harness id, default `pi-bare`) for every thread
- The task runner steers the one thread through harness-bridge run hooks: a write outside the worktree is denied, `outputStopTokens` stops the round, and at a run end it syncs the target and runs the round's pipeline (gates, review, merge) as on Pi, then continues the thread or ends
- Coder tools never write the task log: `ask` and `note` go to the task's tool outbox (`<id>.outbox.jsonl`), which the runner drains at each run end; an ask rests the task until the answer arrives as the next message
- A task's session file holds only the factory's entries (feedback and state); `<dir>/thread.json` maps the factory session to its engine threads
- Views, metrics and cost read transcript and usage through harness-bridge on demand (`src/agents/thread-transcript.ts`); no copy is stored; without a reachable engine only the file's entries show

**Thread supervisor**: a gigachad thread can take the supervisor role over MCP (the Pi supervisor is unchanged).
- CLI-only actions, called by gigachad's pi-host as `factory <action> '<json>' --call`:
  - `grants.issue {role: "supervisor", tools}` answers an unbound grant, `mcpServer` url and header; needs a reachable engine
  - `grants.bind {grant, session}` binds it once to the engine session (`<home>/supervisors/<session>.json`); unbound grants live in the tool server's memory only, so after its restart: issue anew
  - `grants.revoke {session}` drops the session's tokens and binding; `{grant}` only an unbound grant
- A second kit server (`supervisor-port`, `supervisor-state.json`) serves `factory` and `brainstorm` as the Pi supervisor's; `brainstorm.open` comes first
- Notices (`src/pi/thread-supervisors.ts`): one wake line of at most 500 characters per look, not retried; the brainstorm digest heads the next `factory` or `brainstorm` answer
