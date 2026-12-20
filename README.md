# agent-factory

Background coding for agents. A **task** is one request in its own git worktree and branch: a coder agent (Pi) works in rounds, gates check them, and a passed round lands on the target branch. A **wave** is a planned set of tasks on a branch of its own: each task is reviewed, then how they fit together, and the
wave lands on its target as a whole. Agents and hosts reach one core (`src/core.ts`) through the CLI `factory` and the Pi extension. State is plain files; no daemon.

## Concepts

| Term | Meaning |
|---|---|
| **task** | One request, worktree and branch, driven by a detached runner; role `coder` (default) or `documenter`; outside a wave it merges when its agent ends, unreviewed |
| **round** | A coder turn; in a wave, then gates and the reviewer; a failed round returns to the coder, up to `maxRounds`; `outputReportTokens` asks a report, `outputStopTokens` ends it `blocked` (`output limit`) |
| **gates** | The target's `factory.yaml` commands that must pass on exactly the tree that lands |
| **wave** | Tasks on the branch `<target>-<tag with / as ->`, started by `after`, reviewed and landed by the runner as one commit, task commits under `refs/factory/waves/<tag>-<id>`; a `goal` wave gets an orchestrator writing its tasks |
| **plan, specification** | A plan is approved in the brainstorm; each specification is one wave's goal. Its waves build on the plan's central branch. A plan over several repositories lands once every specification is merged, in builds-on order; a failure stops the rest with a notice |
| **dependency** | A (repository, merged commit) pair a wave builds on, read-only at `.deps/<repo dir name>` in every directory of the wave (never committed), shared under `<home>/deps/<plan name>/` until the plan landed |
| **point** | Something a reviewer or coder noted that no round acted on (minor finding, note, handover to an ended task), `open` or `closed`, kept in the brainstorm |
| **contract** | Facts a wave's tasks work by, in the plan's store; architect and orchestrators write them, the supervisor changes them, a change reaches each wave listing it |
| **map** | The repository's directory overviews and per-file notes, each unexplored, stale, check or current. Scouts, coders and documenters write notes; agents read it with `map_read`, launch contexts by role |
| **scout** | A read-only agent answering a concern from the map and the code |
| **card** | The readable form of an event (`VIEWS.md`) |
| **release** | The factory's code as one landed commit, packages installed; the CLI and runners run from it; only `bun run promote` moves the current one, a landing never does; `bun run rollback` returns to the previous |
| **pi-slot** | A worktree with one warm pi; a Pi agent runs in one (`short` cache retention) |
| **thread** | A read-only role child (scout, reviewer, orchestrator, architect) run in the t3 engine by harness-bridge's `runRole`; coder and documenter tasks stay on Pi |

## Invariants every step keeps

- Nothing reaches a target but a commit rebased onto it that passed the gates on exactly that tree; a target only fast-forwards
- A failed git step never leaves a checkout half merged: it returns to its commit, changes restored
- A task that changed a file with a stale note goes back to its coder
- Whoever approves a change did not write it; a reviewer never edits
- A wave never waits silently: what needs the supervisor is a resting stage saying why
- Every notice is delivered once per key, across restarts; a changed state is a new key; it starts the supervisor's turn only when a plan is done, something failed or an agent addresses it
- Interrupted work is retried once by its session; a second time it goes to the supervisor
- A gate proof, land hook, scout or architect runs detached; `src/base/job.ts` tells its state
- A step hitting a limit records a timeout; an agent's cost is stored with its cause

## Lifecycles

- **Task**: `running` → `reviewing` (a wave's task only) → `merging` → `done`; rests in `waiting_answer` or `blocked`; ends `done` or `cancelled`
- **Wave**: `queued` → `orchestrating` → `building` → `reviewing` → `merging` → `merged`; or `blocked` with a reason (`conflict`, `gates`, `dirty`, `infra`, `review_failed`, `rejected`), or `cancelled`
- **Plan**: `declared` → waves merge → (`minors_declared`: a wave for the open minor points) → `landed`, or `landing_failed` (a fix wave, then the landing again)

| Who | Decides |
|---|---|
| owner | the brainstorm: ideas, questions, decisions, specifications; approves a plan |
| supervisor | declares and corrects waves, answers questions, changes contracts, retries, approves, cancels; each a recorded decision |
| architect | the contracts between a plan's specifications, when the plan asks for it |
| orchestrator | a goal wave's tasks and contracts; answers coders; re-plans on coders' handoffs; rules on a block or rejection, twice, then the supervisor |
| coder, documenter | the change; may ask and leave notes |
| reviewer | approves or rejects; blocker and major findings start the next round or a `fix:` task |
| factory | everything state decides: when a task or wave starts, merges and lands, where a notice goes |

## Numbers

- Every cost, time and count: `src/agents/metrics.ts`; costs are unrounded dollars, a card's `cost` cents
- What cannot be known is `null`, never 0: left out of sums, named in `unknown`

## The supervisor's loop

1. Declare the whole plan: approve its brainstorm plan record (one wave per specification), else `waves.start` per wave with `after`; settle shared interfaces in contracts
2. Wait: in Pi notices arrive by themselves, elsewhere `tasks.wait`
3. Decide from the view's `next:` line: answer, correct the plan, retry after fixing the cause, or cancel; then wait
4. Read the plan's card when it lands and `plans.report` for the retro

## `factory.yaml`

The repository's contract with the factory, read from a target-branch commit, not the coder's tree. Example: `src/base/factory.template.yaml`.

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
| `render_map` | a landing first commits the changed rendered map (`.docs/`), before `push` and `after_land`; never blocks (default `true`) |
| `review_preview` | optional: the app a reviewer checks live (below) |
| `preview` | clients only |

Other keys are refused by name. A gate step exits 0 to pass, 75 for a broken environment, else fails;
a failed step reruns once; passing then is `flaky`.

Task gate runs (`gates` in a round or at a task's merge, `task_gates`) get `FACTORY_BASE` (the commit measured against) and `FACTORY_CHANGED` (a file of changed paths); both or neither. Every other gate run gets neither and runs the whole suite: a reduced run never decides a landing.

`review_preview` (`start`, `stop`: argv; `user_visible`: globs; `ready_timeout_s`, default 300) runs around the review of a task changing a `user_visible` path, in the reviewer's slot, env `FACTORY_TASK_ID`. `start` exits 0 once the app serves, its URL the last stdout line and the only origin the browser reaches; it writes only git-ignored paths. `stop` follows every `start`, idempotent, frees what it took. A preview not up records the UI checks `not_checked` with why.

## Install

```bash
git clone https://github.com/patrickab/agent-factory
cd agent-factory
bun install
pi install "$PWD"                  # Pi loads the extension from this clone
bun run promote                    # the first release; again to run later landings
ln -s ~/.pi/agent/factory/releases/current/src/cli.ts ~/.local/bin/factory
```

- On PATH: `pi`, `git`, `bun`, `sh`, `awk`, `flock`, `sleep`; optional `agent-worktree`, `systemd-run`, `memory-store`. Linux only
- Engine: with `engine: { url, token }` in `<home>/agents.yaml` the read-only role children run as t3 threads; else (also when unreachable, logged once) on Pi in pi-slot hosts. The factory never starts the engine
- The target branch needs a committed `factory.yaml` (`/factory init` drafts one); set models first with `factory models.set`

## Where state lives

`<agent dir>` is `PI_CODING_AGENT_DIR` (default `~/.pi/agent`), the factory home `<agent dir>/factory/`, the memory-store root `MEMORY_STORE_ROOT` (default `~/.pi/memory_store`).

| Where | What |
|---|---|
| `<home>/tasks/` | per task record, runner log, lock, inbox |
| `<home>/sessions/<repo>/` | Pi sessions of tasks outside a wave |
| `<home>/waves/` | per wave a link to its home, lock, log; `index/<repo>.json` |
| `<home>/architects/<store>/` | the architect's lock, log, sessions |
| `<home>/scouts/<caller>/<id>/` | a scout's brief, session and report |
| `<home>/threads/<engine session id>.json` | a thread's record (role, prompt, values), written before each run |
| `<home>/tool-server/` | the factory tool server: lock, control socket, bound-token state, `port`, log |
| `<home>/proofs/` | gate proofs |
| `<home>/land-hooks/` | `after_land` runs |
| `<home>/deps/<plan>/` | shared read-only dependency checkouts |
| `<home>/notified.jsonl` | every notice delivered |
| `<home>/agents/<caller>.jsonl` | per agent launch (handle, role, session), per task, wave, plan store or session; a session dir also holds `system-prompt.md`, `contexts/` |
| `<home>/agents.yaml` | per-machine `agents` override (below) |
| `<home>/repos/<path>.yaml`, `models.yaml` | a repository's settings, factory models |
| `<home>/pi-slots/`, `test-slots/`, `gates-slots/` | pool state |
| `<home>/releases/<commit>/`, `releases/current` | releases; current and previous |
| `<root>/<repo>/` (map store) | its map |
| `<root>/<repo>/<plan>/owner-notes.md` | owner notes (can do, differs, limits, open): a line per `owner` entry of an orchestrator, appended once per wave at landing, never rewritten |
| `<root>/<repo>/<plan>/run/` | `plan.jsonl`, `plan.fold`, `contract/`, `report.md`, `tool-failures.jsonl`, `map-use.jsonl` |
| `<root>/<repo>/<plan>/run/waves/<tag>/<id 8>/` | a wave's home: `wave.jsonl`, `.fold`, `orchestrator/`, `reviews/`, `sessions/`, `suite-output.log` |
| repository git dir | `factory-merge.lock`, `factory-merge-pool/` (the merge queue), a pi-slot worktree's `pi-slot.packages.json`; refs `refs/factory/{waves,scouts,plans}/...` |
| `<repo>/../worktrees/<repo>/` | worktrees of pi-slots, gate proofs, plans' central branches |

`defaults.yaml`'s `agents` sets the extensions every factory pi loads, the reading roles' extension tools, hidden tools and prompt fragments per role; `<home>/agents.yaml` replaces each key it sets whole. A missing file fails the launch.

Role files `roles/<role>.role.md` hold a reading role's fixed prompt (Pi and threads share it), its built-in tools (`read`, `grep`, `find`, `ls` only: the read-only guard), its served `factory` tools and its `handoff` schema (a thread's typed result).

The **tool server** (one per machine, started on demand, port in `<home>/tool-server/port`) serves a run's token only its granted tools, each call in a child `src/agent-call.ts`. Orchestrator threads resume across a wave's turns; the others end revoked, record dropped.

## Run facts

`src/base/run-facts.ts` records, append only, the facts the insights read; a failed write is logged as a tool failure, never failing the work.

## Read more

- `AGENTS.md`: the rules every change keeps
- Each module's header: its mechanism
- `factory help <action>`: every action in full
