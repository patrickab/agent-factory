# agent-factory

Background coding work for agents. A **task** is one request in its own git worktree and branch: a coder agent (Pi)
works on it in rounds, gates check them, and a passed round lands on the target branch. A
**wave** is a planned set of tasks on a branch of its own: each task is reviewed, then how they fit together, and the
wave lands on its target as a whole. Agents and hosts reach the factory through one core (`src/core.ts`): the CLI
`factory` and the Pi extension. State is plain files; there is no daemon.

## Concepts

| Term | Meaning |
|---|---|
| **task** | One request, worktree and branch, driven by a detached runner; role `coder` (default) or `documenter`; outside a wave it merges as soon as its agent ends, unreviewed |
| **round** | A coder turn; in a wave, then the gates and the wave's reviewer; a failed round goes back to the coder, up to `maxRounds`; `outputReportTokens` asks a report, `outputStopTokens` ends it `blocked` (`output limit`) |
| **gates** | The commands of the target's `factory.yaml` that must pass on exactly the tree that lands |
| **wave** | Tasks on the branch `<target>-<tag with / as ->`, started by their `after`, reviewed and landed by the runner as one commit, task commits kept under `refs/factory/waves/<tag>-<id>`; a wave with a `goal` gets an orchestrator writing its tasks |
| **plan, specification** | A plan is approved in the repository's brainstorm; each of its specifications is one wave's goal. Its waves build on the plan's central branch, landing on the target once every wave is final |
| **point** | Something a reviewer or coder noted that no round acted on (a minor finding, note, or handover to an ended task), `open` or `closed`, kept in the brainstorm |
| **contract** | Facts a wave's tasks work by, in the plan's store; the architect and orchestrators write them, the supervisor changes them, a change reaches each wave listing it |
| **map** | The repository's store of directory overviews and per-file notes, each unexplored, stale, check or current. Scouts, coders and documenters write notes; agents read it with `map_read`, launch contexts by role |
| **scout** | A read-only agent that answers a concern from the repository's map and the code |
| **card** | The readable form of an event, for people (`VIEWS.md`) |
| **release** | The factory's code as one landed commit with its packages installed; the CLI and runners run from a release; only `bun run promote` moves the current one, a landing never does; `bun run rollback` returns to the previous, `bun run release-status` lists waiting ones |
| **pi-slot** | A worktree folder with one warm pi; every agent runs in one (`short` prompt-cache retention) |

## Invariants every step keeps

- Nothing reaches a target but a commit rebased onto it that passed the gates on exactly that tree; a target only fast-forwards
- A failed git step never leaves a checkout half merged: it returns to its commit, uncommitted changes restored
- A task that changed a file whose note is stale is returned to its coder and not merged
- Whoever approves a change did not write it: the reviewer never edits
- A wave never waits silently: whatever needs the supervisor is a resting stage whose detail says why
- Every notice is delivered once per key, also across restarts; a changed state is a new key
- A notice starts the supervisor's turn only when a plan is done, something went wrong, or an agent addresses it; all else is one quiet line
- Sessions on one repository hear of each other's merges, settings and contract changes as peer notes, never a turn
- Work found interrupted is retried once by its session; a second interruption goes to the supervisor
- A gate proof, land hook, scout or the architect runs detached; `src/base/job.ts` tells running, ended and interrupted apart
- An agent at work that writes nothing for 20 minutes is a notice that needs an answer; nothing is stopped
- A step hitting a limit records a timeout; every agent's cost is stored with its cause

## Lifecycles

- **Task**: `running` → `reviewing` (a wave's task only) → `merging` → `done`; rests in `waiting_answer` or `blocked`; ends `done` or `cancelled`
- **Wave**: `queued` → `orchestrating` → `building` → `reviewing` → `merging` → `merged`; or `blocked` with a reason (`conflict`, `gates`, `dirty`, `infra`, `review_failed`, `rejected`), or `cancelled`
- **Plan**: `declared` → waves merge → (`minors_declared`: one wave for the open minor points) → `landed`, or `landing_failed` (a fix wave runs, then the landing again)

| Who | Decides |
|---|---|
| owner | the brainstorm: ideas, questions, decisions, specifications; approves a plan |
| supervisor | declares and corrects waves, answers questions, changes contracts, retries, approves, cancels; each action is a recorded decision |
| architect | the contracts between a plan's specifications, when the plan asks for it |
| orchestrator | a goal wave's tasks and contracts; answers coders; re-plans on merged tasks' handoffs; rules on a block or rejection, twice, then the supervisor |
| coder, documenter | the change; may ask and leave notes |
| reviewer | approves or rejects; blocker and major findings start the next round or a `fix:` task |
| factory | everything state decides: when a task or wave starts, merges and lands, where a notice goes |

## Numbers

- Every cost, time and count comes from `src/agents/metrics.ts`: one run per agent, from the sessions its records name
- Costs are dollars, unrounded, in every answer; a card's `cost` is the one field in cents
- What cannot be known (a started agent whose session file is gone) is `null`, never 0: left out of every sum and named in `unknown`
- Every per-task number names its window (the plans it spans); a table's foot sums its rows

## The supervisor's loop

1. Declare the whole plan: approve its brainstorm plan record (the factory declares one wave per specification), else `waves.start` per wave with `after`; settle shared interfaces in contracts
2. Wait: in Pi the notices arrive by themselves; elsewhere `tasks.wait`
3. Decide from the view's `next:` line: answer, correct the plan, retry after fixing a cause, or cancel; then wait again
4. Read the plan's card when it lands and `plans.report` for the retro

## `factory.yaml`

The repository's contract with the factory, read from a commit of the target branch, never from the coder's tree. Example: `src/base/factory.template.yaml`.

| Key | What |
|---|---|
| `hooks.after_create` | argv lists run in every worktree the factory makes (install packages here) |
| `hooks.after_merge` | run in the primary checkout after a merge that changed a lockfile |
| `hooks.after_land` | run once per landing on a target, detached, in the primary checkout; env `FACTORY_REPO`, `FACTORY_BRANCH`, `FACTORY_COMMIT`, `FACTORY_PLAN` |
| `gates` | fast checks (types, lint): after every coder turn of a wave's task and at every task's merge |
| `task_gates` | optional: extra commands at every task's merge, after `gates` (the tests the change reaches) |
| `merge_gates` | every check and the whole suites: once per wave at its review (default: `gates`) |
| `protected` | globs the coder must not change (default `.factory/**`) |
| `push` | push a landed target to its upstream (default `true`) |
| `render_map` | a landing first commits the rendered map (`.docs/module-map.md`, `.docs/map/`) when it changed, before `push` and `after_land`; never blocks; rendered files are protected (default `true`) |
| `preview` | read by clients only |

Other keys are refused by name. A gate step that exits 0 passes, 75 means a broken environment, anything else fails;
a failed step runs once more and passing then is `flaky`.

Task gate runs (`gates` in a round, `gates` + `task_gates` at a task's merge) get env `FACTORY_BASE`, the commit the
change is measured against, and `FACTORY_CHANGED`, a file listing the changed paths; both or neither. `merge_gates`,
gate proofs, the plan branch's gates and landings get neither and run the whole suite: a reduced run never decides what
a wave or plan lands. A step may print `factory-tests: <selected>/<total>` or `factory-tests: all <reason>`; the task
records it, the exit code alone judges.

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
- The target branch must hold a committed `factory.yaml` (`/factory init` drafts one); set the models first: `factory models.set '{"models":["provider/model"]}'`
- Pi and gigachad-bot's pi-host run each action in a child of the CLI they loaded, as on disk; the extension's hooks, tools and widget stay loaded until restart

## Where state lives

`<agent dir>` is `PI_CODING_AGENT_DIR` (default `~/.pi/agent`), the factory home `<agent dir>/factory/`, the memory-store root `MEMORY_STORE_ROOT` (default `~/.pi/memory_store`).

| Where | What |
|---|---|
| `<home>/tasks/` | per task `<id>.json` (record), `.log` (runner output), `.lock`, `.inbox` |
| `<home>/sessions/<repo>/` | Pi sessions of tasks outside a wave |
| `<home>/waves/` | per wave a link to its home, `<id>.lock`, `.log`, `.changed`, `.poke`; `index/<repo>.json` |
| `<home>/homes/<tag>/<id 8>/` | a wave's home without a plan store (same layout) |
| `<home>/architects/<store>/` | the architect's lock, turn log and sessions |
| `<home>/scouts/<caller>/<id>/` | a scout's brief, session and report; `queue.lock` per caller |
| `<home>/proofs/` | gate proofs: `<id>.jsonl`, `.log`, `.failing.log`, `.runner.lock` |
| `<home>/land-hooks/` | `after_land` runs: `<id>.json`, `.log`, `.exit`, `.runner.lock` |
| `<home>/landings/` | logs of a plan landing's fix-wave steps |
| `<home>/notified.jsonl` | every notice delivered |
| `<home>/tool-failures.jsonl` | failed tool calls of agents without a plan |
| `<home>/cache/sessions/` | a cache only |
| `<home>/decisions/<origin>.jsonl` | the decisions recorded per origin session |
| `<home>/brainstorm-sessions/<session id>.json` | marks a Pi session as a factory session |
| `<home>/agents/<caller>.jsonl` | one record per agent launch (handle, role, session) per task, wave, plan store or Pi session |
| `<home>/agents.yaml` | per-machine `agents` override (below) |
| `<home>/repos/<path>.yaml`, `models.yaml` | a repository's settings, the factory models |
| `<home>/locks/`, `contracts.lock` | plan, approval, report and contracts locks |
| `<home>/pi-slots/`, `test-slots/`, `gates-slots/` | the pools' state and holds |
| `<home>/releases/<commit>/`, `releases/current` | promoted releases; the current and the previous |
| `<root>/<repo>/` (map store) | the repository's map |
| `<root>/<repo>/brainstorm/run/` | the brainstorm's logs (idea, question, decision, plan, specification, point, feedback) |
| `<root>/<repo>/<plan>/run/` | `plan.jsonl`, `plan.fold`, `contract/`, `report.md`, `tool-failures.jsonl`, `map-use.jsonl` |
| `<root>/<repo>/<plan>/run/waves/<tag>/<id 8>/` | a wave's home: `wave.jsonl`, `wave.fold`, `orchestrator/`, `reviews/`, `sessions/`, `suite-output.log` |
| repository git dir | `factory-merge.lock`, `factory-merge-pool/` (the merge queue), a pi-slot worktree's `pi-slot.packages.json`; refs `refs/factory/{waves,scouts,plans}/...` |
| `<repo>/../worktrees/<repo>/` | worktrees of pi-slots, gate proofs and plans' central branches (`agent-worktree` places a plan's when on PATH) |

The extensions every factory pi loads, the extension tools the reading roles see, the hidden tools and the prompt fragment files per role come from `defaults.yaml`'s `agents`; `<home>/agents.yaml` replaces each key it sets whole. A missing extension or fragment file fails the launch.

An agent's session dir also holds `system-prompt.md` and `contexts/<session id>.jsonl` (its launch context).

## Read more

- `AGENTS.md`: the rules every change keeps
<<<<<<< e818ca28737d3147800c067c1caf2e60415eb059
- The header comment of each module: its mechanism
=======
- Each module's header comment: its mechanism
- `factory help <action>`: every action in full
>>>>>>> a58825c1a7825c8391ecde13c26e6a6f72fc7892
