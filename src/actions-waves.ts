/**
 * The waves namespace: every `waves.*` action and `sessions.cost`, over the wave domain (`wave-start.ts`,
 * `wave-views.ts`, `wave-update.ts`, `wave-store.ts`), and the bodies of retry, cancel, remove and message.
 * - A stage change is a compare-and-append on the log (`wave-store.ts`), then a poke; `WaveView.actions` holds the same
 *   predicates
 * - `waves.retry` of a plan's wave syncs the plan's target into its central branch (`syncPlanBranch`) before anything
 *   else: a conflict blocks the wave and the retry does nothing more
 * - `waves.message` pokes a building or orchestrating wave so its orchestrator's turn comes at once (an orchestrating
 *   one waiting on its question takes it then); a wave past building answers with a notice (`notify.ts`)
 */
import { action, namespace, nonEmpty, primaryOf, REPO, TAG, tagParam, WAVE_ID, WAVE_TASK_ITEM } from "./action.ts";
import { THINKING_LEVELS, type WaveDeclaration, type WaveStage, type WaveView } from "./answers.ts";
import { card, decision, waveCard, waveState } from "./cards.ts";
import { orchestratorQuestionCause, waveCause } from "./decisions.ts";
import { syncConflictText, syncPlanBranch } from "./plan-store.ts";
import { git } from "./git.ts";
import { deleteTask, localBranchExists, type RunnerEnv } from "./launch.ts";
import { unlockFile } from "./lock.ts";
import { readPlanState } from "./plan-state.ts";
import { runCommand } from "./run.ts";
import { schemaOf } from "./settings.ts";
import { approveRestingTask, droppedWork, retryRestingTask, withTaskLock } from "./task-steps.ts";
import { refusal, taskView, type TaskView } from "./task-views.ts";
import { tasksById, type TaskRecord } from "./tasks.ts";
import { dollars, errorText, FactoryError, isBusy, oneLine, plural, short, toCents } from "./util.ts";
import { openOrchestratorQuestionIndex, waveFinal, type NewWaveEvent } from "./wave-record.ts";
import { addWaveTasks, cancelWaveWork, declareWave, detachOrphanedBranch, recordNeverStart, reproveWave } from "./wave-start.ts";
import { appendWaveEvents, findWave, liveWaveRunners, listWaves, lockWave, pokeWave, pokeWaveRunner, readWave, removeWave, stopWaveRunners, waveLockPath, waveRecords } from "./wave-store.ts";
import { updateWave } from "./wave-update.ts";
import { isRedOnBase, listWaveAnswer, lookWave, recordWaveTotals, removalBlockers, sessionCost, waveDetail, waveTaskViews, wavesAfter } from "./wave-views.ts";

/** `waves.remove` removes a done task with its wave: it refuses only a running task or one waiting for its answer. */
function requireRemovable(view: TaskView): void {
  const refused = refusal(view, "tasks.remove", null);
  if (refused !== null) throw refused;
}

/** The wave's stage, `interrupted (<stage> ...)` when no runner drives it. */
function waveStageText(view: WaveView): string {
  return view.interrupted ? `interrupted (${view.stage}, no runner)` : view.stage;
}

/** Appends `ahead` and the stage `to` when the wave is at `from` (compare-and-append), else `refused` naming `what`. */
async function moveWave(id: string, from: WaveStage, to: WaveStage, what: string, ahead: NewWaveEvent[] = []): Promise<void> {
  await appendWaveEvents(id, (fold) => {
    if (fold.stage !== from) throw new FactoryError("refused", `wave ${short(id)} is ${fold.stage}, ${what}`);
    return [...ahead, { kind: "stage", stage: to, reason: null }];
  });
}

/** The tip of the wave's target a retry works from: a plan's central branch synced first, `conflict` when that sync conflicts. */
async function retryBase(declaration: WaveDeclaration): Promise<{ commit: string; conflict: string | null }> {
  const plan = declaration.plan === null ? null : await readPlanState(declaration.plan);
  if (plan === null) return { commit: await git(runCommand, declaration.repo, ["rev-parse", "--verify", `refs/heads/${declaration.target}^{commit}`]), conflict: null };
  const { tip, conflicts } = await syncPlanBranch(plan);
  return { commit: tip, conflict: conflicts.length === 0 ? null : syncConflictText(plan, conflicts) };
}

type RetryResult = { wave: WaveView; commit: string; retried: string[]; refused: { id: string; why: string }[] };

async function retryWave(waveId: string, env: RunnerEnv | undefined): Promise<RetryResult> {
  const file = await findWave(waveId);
  const { view } = await lookWave(file.declaration.id);
  const { id } = view;
  if (!view.actions.includes("waves.retry")) throw new FactoryError("refused", `wave ${short(id)} is ${waveStageText(view)}, retry needs blocked (not rejected: rule on it with waves.add or a ruling) or interrupted`);
  const { commit, conflict } = await retryBase(file.declaration);
  if (conflict !== null) {
    const detail = `${conflict}; waves.retry tries again after that merge`;
    await appendWaveEvents(id, (fold) => (waveFinal(fold.stage) ? null : [{ kind: "stage", stage: "blocked", reason: "conflict", detail }]));
    return { wave: (await lookWave(id)).view, commit, retried: [], refused: [] };
  }
  // Blocked with tasks not started or not finished (a launch failed): build again, the runner starts them. Blocked
  // otherwise: review and merge again from the rebase. Interrupted: the runner resumes the stage the log holds.
  if (view.stage === "blocked") {
    // Blocked at its start: queued again, it starts once its branch can.
    const unfinished = view.tasks.some((task) => task.state !== "done" && task.state !== "cancelled");
    let to: WaveStage = unfinished || view.stackedOn.length > 0 ? "building" : "reviewing";
    // An orchestrator that ended without orchestration or without a task: its turn runs again.
    if (file.fold.goal !== undefined && file.fold.orchestration === null) to = "orchestrating";
    if (!file.fold.started) to = "queued";
    // Blocked by a failed gate proof: the target's tip is proven again.
    const reproved = await reproveWave(file.fold, env ?? process.env);
    await moveWave(id, "blocked", to, "retry needs blocked or interrupted", reproved === null ? [] : [reproved]);
  }
  // Its tasks a dead runner left running (`interrupted`) run again through `tasks.retry`'s internals, those waiting
  // on a red base (`BASE_RED`) merge again through `tasks.approve`'s; a refusal is named in the answer and keeps no
  // other from its retry.
  const records = await tasksById();
  const { views } = await waveTaskViews(file.fold, { records });
  const outcomes = await Promise.all(
    [...views.values()]
      .filter((task) => task.interrupted || isRedOnBase(task))
      .map(async (task) => {
        try {
          const record = records.get(task.id) as TaskRecord;
          await (task.interrupted ? retryRestingTask(record, env) : approveRestingTask(record, env));
          return { id: task.id, why: null };
        } catch (error) {
          return { id: task.id, why: oneLine(errorText(error)) };
        }
      }),
  );
  const retried = outcomes.filter((outcome) => outcome.why === null).map((outcome) => outcome.id);
  const refused = outcomes.flatMap((outcome) => (outcome.why === null ? [] : [{ id: outcome.id, why: outcome.why }]));
  await pokeWaveRunner(id, env);
  return { wave: (await lookWave(id)).view, commit, retried, refused };
}

async function cancelWave(waveId: string, env: RunnerEnv | undefined): Promise<{ wave: WaveView }> {
  const { id } = (await findWave(waveId)).declaration;
  // The stage first: a runner (or a poke from a task's runner) that looks now sees the wave rest and starts nothing.
  await appendWaveEvents(id, (fold) => {
    if (waveFinal(fold.stage)) throw new FactoryError("refused", `wave ${short(id)} is ${fold.stage} already`);
    return [{ kind: "stage", stage: "cancelled", reason: null }];
  });
  await stopWaveRunners(id);
  // The waves not started that wait for it can never start: each records why (once). A started one is stacked on
  // it: a poke lets its runner see that.
  for (const fold of wavesAfter(id, await listWaves({ scope: "open" }))) {
    if (fold.started) await pokeWave(fold.id, env).catch(() => undefined);
    else await recordNeverStart(fold).catch(() => undefined);
  }
  const failures = await cancelWaveWork(id, env);
  await recordWaveTotals(id);
  if (failures.length > 0) throw new FactoryError("failed", `wave ${short(id)} is cancelled, but cleaning up after it failed (${failures.join("; ")}); cancel its tasks with tasks.cancel, put its branch back by hand`);
  return { wave: (await lookWave(id)).view };
}

async function removeWaveWithTasks(waveId: string, force: boolean): Promise<{ removed: string }> {
  const { declaration } = await findWave(waveId);
  const { id, repo } = declaration;
  const shown = short(id);
  // The runner's lock for the whole removal: no poke starts a runner meanwhile.
  try {
    await lockWave(id);
  } catch (error) {
    if (isBusy(error)) throw new FactoryError("refused", `wave ${shown} has a runner, cancel it first`);
    throw error;
  }
  try {
    if ((await liveWaveRunners(id)).length > 0) throw new FactoryError("refused", `wave ${shown} has a runner, cancel it first`);
    const removed = (await readWave(id)).fold;
    const { stage, branch, started, target } = removed;
    const blockers = removalBlockers(removed, await listWaves({ scope: "open" }));
    if (blockers.length > 0) {
      const names = blockers.map((fold) => `${fold.tag} (${short(fold.id)}, ${fold.stage}, ${fold.started ? "started on its change" : "not started"})`).join(", ");
      const one = blockers.length === 1;
      throw new FactoryError("refused", `wave ${shown}: the ${one ? "wave" : "waves"} ${names} ${one ? "comes" : "come"} after it, cancel or remove ${one ? "that" : "those"} first`);
    }
    const records = await waveRecords(id);
    // Every refusal before anything is deleted.
    for (const record of records) {
      try {
        const view = await taskView(record);
        requireRemovable(view);
        await droppedWork(record, force, stage === "merged" && view.state === "done");
      } catch (error) {
        if (error instanceof FactoryError) throw new FactoryError(error.code, `wave ${shown}: ${error.message}`, error.detail);
        throw error;
      }
    }
    for (const record of records) {
      await withTaskLock(
        record,
        async (view) => requireRemovable(view),
        async (view) => {
          await droppedWork(record, force, stage === "merged" && view.state === "done");
          await deleteTask(record);
        },
      );
    }
    // Before the branch: `git branch -D` refuses a branch a worktree has checked out.
    await detachOrphanedBranch(repo, declaration.branch);
    // Only a branch the target has all of: a merged wave's (a `squash` wave's runner deleted it already, its commits
    // stay under their ref, which the factory never deletes), or an empty one of a wave that never started. Any other
    // branch may hold work nobody merged.
    const empty = async () => (await runCommand(["git", "merge-base", "--is-ancestor", branch, target], { cwd: repo })).exitCode === 0;
    const isHeldByOpenWave = (await listWaves({ repo, scope: "open" })).some(({ fold }) => fold.id !== id && fold.branch === branch && fold.stage !== "merged" && fold.stage !== "cancelled");
    if (!isHeldByOpenWave && (await localBranchExists(repo, branch)) && (stage === "merged" || (!started && (await empty())))) {
      const deleted = await runCommand(["git", "branch", "-D", branch], { cwd: repo });
      if (deleted.exitCode !== 0) throw new FactoryError("failed", `wave ${shown}: deleting its branch ${branch} failed: ${oneLine(deleted.output)}`);
    }
    await removeWave(id);
    return { removed: id };
  } finally {
    await unlockFile(waveLockPath(id)).catch(() => undefined);
  }
}

/** The text of the orchestrator's open question in `events`, null when none is open. */
function openQuestion(events: readonly { kind: string }[]): string | null {
  const index = openOrchestratorQuestionIndex(events);
  // SAFETY: the index names an orchestrator `question` event, which carries its text.
  return index === -1 ? null : (events[index] as unknown as { text: string }).text;
}

async function messageOrchestrator(waveId: string, message: string, env: RunnerEnv | undefined): Promise<{ wave: WaveView; question: string | null }> {
  const text = nonEmpty(message);
  if (text === undefined) throw new FactoryError("invalid", "waves.message: text must not be empty");
  const id = (await findWave(waveId)).declaration.id;
  let question: string | null = null;
  let isPoked = false;
  await appendWaveEvents(id, async (fold) => {
    if (fold.goal === undefined) throw new FactoryError("refused", `wave ${id.slice(0, 8)} was declared with tasks: it has no orchestrator`);
    if (waveFinal(fold.stage)) throw new FactoryError("refused", `wave ${id.slice(0, 8)} is ${fold.stage}: its orchestrator takes no more turns`);
    // The chooser's fold carries no events: read the log (under the lock) for the open question.
    question = openQuestion((await readWave(id)).events);
    isPoked = fold.stage === "building" || fold.stage === "orchestrating";
    return [{ kind: "message", text }];
  });
  if (isPoked) await pokeWave(id, env).catch(() => undefined);
  return { wave: (await lookWave(id)).view, question };
}

export const WAVES = namespace({
  name: "waves",
  actions: {
    "waves.start": action({
      summary: "Declare a wave: tasks, a goal its orchestrator works out, or both, on one new branch off the target, reviewed and merged once",
      help: "- Branch: `<target>-<tag with / as ->`, cut off the target (a plan's central branch when plan is set, else the checked-out branch)\n- Needs tasks, a goal or both; each task starts once the tasks it names in after are done\n- With goal: the wave starts orchestrating; its orchestrator reads the code, writes contracts and the tasks beyond those given\n- With after: queued; its branch is cut and its tasks start once every wave in after has merged its tasks, on a stack commit holding the changes of those not yet merged; a conflict between them keeps it queued\n- Without after on a tip not known green: starts at once while its gate proof runs; its tasks start once the proof passed; a failing proof blocks it (`gates`) until waves.retry\n- With plan and without after: the plan's target is brought into its central branch first (fast-forward or one merge commit), so the wave branches off and proves that tip\n- Settings (rounds, review, models) are resolved once from the repository's over overrides and kept by the wave\n- Answers `{wave}`: the wave's view, stage queued or started\n- Refused (invalid): empty tag or title; a title not conventional; neither goal nor request; neither tasks nor goal; goal, specifications or contracts without plan; invalid tasks; a branch name git rejects\n- Refused: a repository not registered; a missing model; tasks whose files overlap with no after path between them; the branch exists and is not a cancelled wave's; merging the plan's target into its central branch conflicts (merge it by hand in the plan's worktree)",
      params: {
        repo: REPO,
        tag: { ...TAG, description: "Its tasks carry it" },
        title: { type: "string", description: "Conventional commit form" },
        request: { type: "string", description: "An extra instruction for the wave's reviewer beside the goal. Needed without a goal" },
        tasks: { type: "array", description: "With a goal: the tasks the wave starts with. model: small or big (default big), the coder's tier", items: WAVE_TASK_ITEM },
        goal: { type: "string", description: "Instead of or beside tasks; the orchestrator decides the tasks and their order. Needs plan" },
        specifications: { type: "array", items: { type: "string" }, description: "Ids of the plan's specifications the wave serves, a link only. Needs plan" },
        thinking: { type: "string", enum: [...THINKING_LEVELS], description: "The orchestrator's; default medium" },
        plan: { type: "string", description: "The plan the wave works from" },
        after: { type: "array", items: { type: "string" }, description: "By tag (the newest not cancelled) or id, same repository and target" },
        contracts: { type: "array", items: { type: "string" }, description: "The coders work by them; core is added when it exists. Needs plan" },
        overrides: { type: "object", properties: schemaOf("wave") },
      },
      required: ["repo", "tag", "title"],
      mutates: true,
      repair: true,
      run: (params, context) => declareWave(params, context),
      view: (result) => waveCard(result.wave, `${result.wave.stage === "queued" ? "declared" : "started"} wave ${result.wave.tag}`),
    }),
    "waves.add": action({
      summary: "Add tasks to a wave",
      help: "- after may name the wave's existing keys\n- A blocked or reviewing wave builds again\n- Pending tasks that can never start (a task they wait for was cancelled or removed) are dropped: they count as cancelled\n- Answers `{wave}`\n- Refused: a merged or cancelled wave; invalid tasks or a missing model; overlapping files as for waves.start",
      params: {
        id: WAVE_ID,
        tasks: { type: "array", description: "As for waves.start", items: WAVE_TASK_ITEM },
      },
      required: ["id", "tasks"],
      mutates: true,
      repair: true,
      run: (params, { env }) => addWaveTasks(params.id, params.tasks, env),
      // A decision only when it answers a rejection or a block: `actionView` makes it one with the key it answers.
      view: (result, params) => {
        const added = params.tasks.map((task) => task as Record<string, unknown>);
        const text = added.map((task) => `- **${String(task.key)}**: ${String(task.title)}`).join("\n");
        return { ...decision(waveCard(result.wave, ""), `added ${plural(added.length, "task")} to wave ${result.wave.tag}`, text), kind: "action" };
      },
      decides: (params) => waveCause(params.id, ["blocked"]),
    }),
    "waves.get": action({
      summary: "Show one wave with its tasks and agents",
      help: "- Answers `{wave, agents}`\n  - wave: declaration, stage, contracts, tasks (request as markdown, files, state, usage), counts, task reviews, reviews, merge, feedback, usage\n  - agents: AgentRow each with its recorded launch; its id is the contexts.get handle\n- Refused (not_found): no wave matches id",
      params: { id: WAVE_ID },
      required: ["id"],
      mutates: false,
      run: (params) => waveDetail(params.id),
      view: (result) => waveCard(result.wave, `wave ${result.wave.tag}`),
    }),
    "sessions.cost": action({
      summary: "What the factory spent for a Pi session, in dollars",
      help: "- Counts the waves it declared (their tasks, reviewers, orchestrators and scouts), the tasks it started outside a wave, the plans whose architect it gave a turn with their scouts, the scouts it sent\n- Answers `{cost, waves, tasks, plans, scouts}`\n- Refused (invalid): no origin outside a Pi session",
      params: { origin: { type: "string", description: "Default: the calling session" } },
      mutates: false,
      run: async (params, { origin }) => {
        const session = nonEmpty(params.origin) ?? origin;
        if (session === undefined) throw new FactoryError("invalid", "sessions.cost needs origin, the session's id, outside a Pi session");
        return sessionCost(session);
      },
      view: (result) => card("action", "quiet", `${dollars(result.cost)} spent by the factory`, { cost: toCents(result.cost) }),
    }),
    "waves.list": action({
      summary: "List waves with their orchestrators, plans' agents, factory tree and agents table",
      help: "- Default: the open waves and those ended within 24 hours; `all: true` the whole history\n- Filters repo, tag, origin, open combine; plan: every wave of that plan, ended or not; id: that one wave\n- With origin also the plans whose architect the session gave a turn, the session's agents outside its waves, and its brainstorm\n- With origin the tree's header and the agents foot cover the session's whole history whatever the window: its ended waves outside the listing by their kept totals, the plans of every one of its waves' stores, its tasks outside waves; the agents rows keep the window. id, plan, tag, repo narrow them\n- Header: over the done tasks of the last ≤10 ended plans (averagedPlans): costPerTask, timePerTask the means of their own cost and time; allInCostPerTask the plans' whole cost over them; planTimePerTask the throughput, plan durations over them\n- Tree groups: now (work at it or waiting for a ruling), plans (brainstorm, open plans by plan name, open waves without a plan), history (ended plans, waves and tasks)\n- Answers `{waves, orchestrators, plans, tree: {header: {active, cost, costPerTask, timePerTask, allInCostPerTask, planTimePerTask, averagedPlans}, now, plans, history}, agents: {rows, foot}, brainstorm: {repo, store, logs, graph: {nodes, roots}} | null}`; brainstorm is null without origin or for an ordinary session\n- Refused (invalid): an empty origin or an invalid tag; (not_found) an unknown id",
      params: {
        repo: { type: "string", description: "Only this repository's waves" },
        tag: { type: "string", description: "Only the waves under this tag" },
        origin: { type: "string", description: "Only the waves this session declared" },
        open: { type: "boolean", description: "true: only the waves not merged or cancelled" },
        id: { type: "string", description: "Only this wave: its id or a unique prefix" },
        plan: { type: "string", description: "Only this plan store's waves, ended or not" },
        all: { type: "boolean", description: "true: also the waves ended more than 24 hours ago" },
      },
      mutates: false,
      run: async (params, { cwd }) => {
        const tag = tagParam("waves.list", params.tag);
        const repo = params.repo === undefined ? undefined : await primaryOf(params.repo, cwd);
        const origin = params.origin === undefined ? undefined : nonEmpty(params.origin)?.trim();
        if (params.origin !== undefined && origin === undefined) throw new FactoryError("invalid", "waves.list: origin must be a non-empty session id");
        return listWaveAnswer({ ...params, repo, tag, origin, plan: nonEmpty(params.plan) });
      },
      // The finished ones as a count: a long history must not fill an agent's context.
      view: (result) => {
        const open = result.waves.filter((wave) => !waveFinal(wave.stage));
        return card("action", "quiet", result.waves.length === 0 ? "no waves" : plural(result.waves.length, "wave"), {
          rows: [
            ...open.map((wave) => ({ label: wave.tag, text: `${waveState(wave)}  ${wave.counts.done}/${wave.counts.total}  ${short(wave.id)}  ${wave.title}` })),
            ...(open.length < result.waves.length ? [{ label: "merged or cancelled", text: `${result.waves.length - open.length}, not shown` }] : []),
          ],
        });
      },
    }),
    "waves.retry": action({
      summary: "Run a blocked or interrupted wave again, a plan's wave after merging the plan's target into its central branch",
      help: "- A plan's wave: the plan's target is brought into its central branch first (fast-forward or one merge commit); a conflict blocks the wave (conflict) until merged by hand in the plan's worktree, and nothing more of the retry runs\n- Blocked with tasks not started or not finished: builds again; blocked otherwise: review and merge again from the rebase; blocked before its start: queued again; an orchestrator that ended without orchestration: its turn runs again\n- Blocked by a failed or interrupted gate proof: its branch moves to the target's tip, that tip is proven again, then it builds\n- Interrupted: resumes from its log\n- Also retries each interrupted task of the wave and merges again each task waiting on a red base; a task's refusal keeps no other from its retry\n- Answers `{wave, commit, retried: task ids, refused: {id, why}[]}`; commit: the tip of the wave's target it works from\n- Refused: the wave is neither blocked nor interrupted",
      params: { id: WAVE_ID },
      required: ["id"],
      mutates: true,
      run: (params, { env }) => retryWave(params.id, env),
      view: (result) => {
        const lines = [`- from ${result.wave.target} at ${short(result.commit)}`, ...result.retried.map((id) => `- retried task ${short(id)}`), ...result.refused.map((task) => `- refused task ${short(task.id)}: ${task.why}`)];
        return decision(waveCard(result.wave, ""), `retried wave ${result.wave.tag}`, lines.join("\n"));
      },
      decides: (params) => waveCause(params.id),
    }),
    "waves.cancel": action({
      summary: "Stop a wave and cancel its unfinished tasks",
      help: "- Stops its runner; its branch stays\n- Waves after it that have not started can never start; started ones stacked on it are told\n- Answers `{wave}`\n- Refused: the wave is merged or cancelled already\n- Failed: cancelled, but cleaning up its tasks or branch failed; the error names what to do by hand",
      params: { id: WAVE_ID },
      required: ["id"],
      mutates: true,
      run: (params, { env }) => cancelWave(params.id, env),
      view: (result) => decision(waveCard(result.wave, ""), `cancelled wave ${result.wave.tag}`),
      decides: (params) => waveCause(params.id),
    }),
    "waves.remove": action({
      summary: "Delete a wave's record and its tasks",
      help: "- Tasks are removed as tasks.remove does; one with uncommitted work only with force\n- Its branch is deleted only when the wave is merged, or never started and empty, and no open wave holds it\n- Answers `{removed: id}`\n- Refused: the wave has a runner; one of its tasks is not removable; a wave comes after it (cancel or remove that first)",
      params: { id: WAVE_ID, force: { type: "boolean", description: "Also drop its tasks' commits their target lacks and uncommitted changes" } },
      required: ["id"],
      mutates: true,
      run: (params) => removeWaveWithTasks(params.id, params.force === true),
      view: (result) => card("action", "quiet", `removed wave ${short(result.removed)}`, { id: short(result.removed) }),
    }),
    "waves.message": action({
      summary: "Send a message to a wave's orchestrator: an answer to its question, or unasked",
      help: "- A building or orchestrating wave's orchestrator takes a turn for it at once (an orchestrating wave without a task waits for this answer); any other reads it at the start of its next turn; a wave that reviews, merges or waits for approval answers with a notice instead\n- A requirement that changes what the wave builds is waves.update with goal\n- Answers `{wave, question}`: question is the orchestrator's open question it answers, null when none was open\n- Refused: empty text; a wave declared with tasks (no orchestrator); a merged or cancelled wave",
      params: {
        id: WAVE_ID,
        text: { type: "string", description: "The message" },
      },
      required: ["id", "text"],
      mutates: true,
      run: (params, { env }) => messageOrchestrator(params.id, params.text, env),
      view: (result, params) =>
        decision(waveCard(result.wave, ""), `message to the orchestrator of wave ${result.wave.tag}`, params.text, [
          { label: "read", text: "building, orchestrating: a turn at once; reviewing, merging: a notice; else the orchestrator's next turn" },
        ]),
      decides: (params) => orchestratorQuestionCause(params.id),
    }),
    "waves.update": action({
      summary: "Change a wave's title, reviewer request, goal, specifications or the waves it waits for",
      help: [
        "- Give at least one of title, request, goal, specifications, after; all go into one `update` event, only the fields that differ",
        "- `request`: an extra instruction for the wave's reviewer beside its goal; a review that already runs keeps the text it started with",
        "- `goal`: whole new requirements of an orchestrated wave; a started wave returns to `orchestrating` and its orchestrator writes or changes the tasks; coders learn of it only through the orchestrator",
        "- `specifications`: replaces the ids of the plan's specifications the wave serves (`[]`: none); a link only, no turn, no stage change",
        "- `after`: replaces the waves it waits for (`[]`: none); it then starts on the target's tip once they are merged",
        "- A changed goal or order pokes the runner; title, request and specifications poke nothing",
        "- Answers `{wave, changed}`",
        "- Refused: the wave is merged or cancelled; goal for a wave declared with tasks (no orchestrator) or one reviewing, merging, merged or cancelled (declare a new wave); specifications for a wave without a plan or ids the plan lacks; after once a task started",
      ].join("\n"),
      params: {
        id: WAVE_ID,
        title: { type: "string" },
        request: { type: "string", description: "An extra instruction for the wave's reviewer beside its goal" },
        goal: { type: "string", description: "The new goal, whole" },
        specifications: { type: "array", items: { type: "string" }, description: "Replace the specification ids; []: none" },
        after: { type: "array", items: { type: "string" }, description: "Tags or ids of waves, replacing the old; []: none" },
      },
      required: ["id"],
      mutates: true,
      run: (params, { env }) => updateWave(params, env),
      view: (result, params) =>
        decision(waveCard(result.wave, ""), result.changed ? `updated wave ${result.wave.tag}` : `wave ${result.wave.tag}: nothing changed`, params.request, [
          ...(params.title === undefined ? [] : [{ label: "title", text: params.title }]),
          ...(params.goal === undefined ? [] : [{ label: "goal", text: "changed: the orchestrator takes a turn" }]),
          ...(params.specifications === undefined ? [] : [{ label: "specifications", text: (result.wave.specifications ?? []).join(", ") || "none" }]),
          ...(params.after === undefined ? [] : [{ label: "after", text: result.wave.after.map(short).join(", ") || "none" }]),
        ]),
      decides: (params) => waveCause(params.id),
    }),
  },
  toolBlurb: "A wave's after names waves it waits for; a task's after names keys of its wave.",
});
