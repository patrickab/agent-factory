/**
 * The tasks namespace: every `tasks.*` action over the task domain (`task-views.ts`, `task-steps.ts`), the change of a
 * wave's task (`wave-update.ts`) and the supervisor's completion signal `tasks.wait`.
 * - `tasks.retry` and `tasks.message` name their task by `id` or by `wave` and `key` (`namedTaskId`)
 * - `tasks.wait` polls until the watched tasks and waves rest or one needs attention, or the timeout passes. A queued
 *   wave that can still start does neither: it starts once the waves it waits for merge
 * - A session file is parsed again only when it changed (`sessionSummary`)
 */
import { setTimeout as sleep } from "node:timers/promises";
import { action, ID, namespace, nonEmpty, primaryOf, REPO, stringsParam, TAG, TAG_FILTER, tagParam, WAIT_TIMEOUT_MS } from "./action.ts";
import { TASK_LANES, TASK_ROLES, THINKING_LEVELS, TIERS, type WaveView } from "../answers.ts";
import { card, decision, proofCard, taskCard, taskState, waveCard, waveState } from "../views/cards.ts";
import { requireConventionalTitle } from "../task/commitmsg.ts";
import { taskCause, waveCause } from "../notify/decisions.ts";
import { findProof, proofNeedsAttention, proofRests, proofView, type ProofView } from "../task/gates-prove.ts";
import { checkedOutBranch, diffFileCounts, git, treeDiff } from "../base/git.ts";
import { deleteTask, launchTask, localBranchExists } from "../task/launch.ts";
import { requireModels } from "../base/models.ts";
import { runCommand } from "../base/run.ts";
import { taskMainBranch } from "../task/runner.ts";
import { checkSettings, loadSettings, resolveSettings, roleModel, schemaOf, TASK_TIERS, taskCoderTier, WAVE_TIERS } from "../base/settings.ts";
import { isFinal } from "../task/state.ts";
import { TASK_BODY_PROPERTIES } from "../task/task-shape.ts";
import {
  approveRestingTask,
  cancelPendingWaveTask,
  cancelTask,
  droppedWork,
  findTask,
  findTaskOrPending,
  fromParam,
  isPending,
  messageTask,
  namedTaskId,
  pokeWaveOf,
  requireAction,
  requireNoOpenWaveBranch,
  retryRestingTask,
  withTaskLock,
} from "../task/task-steps.ts";
import { needsAttention, rests, taskTimeline, tasksIn, taskView, type TaskView } from "../task/task-views.ts";
import { listTasks, tasksById, type TaskRecord } from "../task/tasks.ts";
import { FactoryError, plural, short } from "../base/util.ts";
import type { WaveFile } from "../wave/wave-record.ts";
import { listWaves, readWave, findWave } from "../wave/wave-store.ts";
import { updateTask } from "../wave/wave-update.ts";
import { lookWave, waveLookRests, waveNeedsAttention, isRedOnBase } from "../wave/wave-views.ts";

const WAIT_POLL_MS = 500;

/** What a `tasks.wait` watches, read again on every poll: new tasks and waves of a tag count as they appear. */
type Watched = () => Promise<{ records: TaskRecord[]; waves: WaveFile[]; proofs?: string[] }>;

/** `proofs` only when the wait watches gate proofs: the answer of every other wait is as before. */
export type WaitAnswer = { tasks: TaskView[]; waves: WaveView[]; proofs?: ProofView[]; attention: string[]; timedOut: boolean };

/**
 * `tasks.wait`: polls the watched tasks and waves until all rest, one needs attention, the deadline passes or nothing
 * is watched. A cancelled task of a watched wave needs no attention: it left the wave, which goes on without it.
 */
async function waitForTasks(watched: Watched, timeoutMs: number, signal: AbortSignal | undefined): Promise<WaitAnswer> {
  const deadline = Date.now() + timeoutMs;
  while (true) {
    if (signal?.aborted) throw new FactoryError("failed", "tasks.wait was aborted");
    const timedOut = Date.now() >= deadline;
    const { records, waves: files, proofs: proofIds = [] } = await watched();
    const waveIds = new Set(files.map((file) => file.declaration.id));
    // A watched wave's task counts once its wave names it: its record exists before, and a fast coder may rest there
    // while the wave's view still shows the task pending, without its id.
    const named = new Set(files.flatMap((file) => file.fold.tasks.filter((task) => task.started).map((task) => task.id)));
    const recorded = records.filter((record) => record.wave === null || !waveIds.has(record.wave) || named.has(record.id));
    // One read of the task records and the waves for every watched wave, as `waves.list` does.
    const all = files.length === 0 ? [] : await listWaves();
    const read = { records: files.length === 0 ? new Map() : await tasksById() };
    const [tasks, looks, proofs] = await Promise.all([Promise.all(recorded.map((record) => taskView(record))), Promise.all(files.map((file) => lookWave(file.declaration.id, all, read))), Promise.all(proofIds.map(proofView))]);
    // A watched wave answers for its cancelled task (it left the wave) and its task red on base (the wave blocks on it).
    const isWavesToAnswer = (view: TaskView) => view.wave !== null && waveIds.has(view.wave) && (view.state === "cancelled" || isRedOnBase(view));
    const attention = [
      ...tasks.filter((view) => needsAttention(view) && !isWavesToAnswer(view)).map((view) => view.id),
      ...looks.filter(waveNeedsAttention).map((look) => look.view.id),
      ...proofs.filter(proofNeedsAttention).map((proof) => proof.id),
    ];
    const answer = { tasks, waves: looks.map((look) => look.view), ...(proofs.length === 0 ? {} : { proofs }), attention };
    if ((tasks.every(rests) && looks.every(waveLookRests) && proofs.every(proofRests)) || attention.length > 0) return { ...answer, timedOut: false };
    if (timedOut) return { ...answer, timedOut: true };
    // An abort ends the sleep; the loop head answers it.
    await sleep(Math.max(0, Math.min(WAIT_POLL_MS, deadline - Date.now())), undefined, { signal }).catch(() => undefined);
  }
}

/** The watched subjects of a `tasks.wait` given its ids: resolved once, so a prefix that turns ambiguous later does not end the wait. */
async function watchedIds(ids: readonly string[]): Promise<Watched> {
  const records: TaskRecord[] = [];
  const proofs: string[] = [];
  for (const id of ids) {
    // An id no task has may be a proof's.
    const record = await findTask(id).catch(async (error: unknown) => {
      if (!(error instanceof FactoryError && error.code === "not_found")) throw error;
      proofs.push(await findProof(id).catch(() => Promise.reject(error)));
      return undefined;
    });
    if (record !== undefined) records.push(record);
  }
  return async () => ({ records, waves: [], proofs });
}

/** A text param that must not be empty. */
function requiredText(action: string, key: string, value: string): string {
  const text = nonEmpty(value);
  if (text === undefined) throw new FactoryError("invalid", `${action} needs a ${key} that is not empty`);
  return text;
}

const TASK_BY_KEY = {
  wave: { type: "string", description: "With key, instead of id" },
  key: { type: "string", description: "A task's key in its wave" },
} as const;

export const TASKS = namespace({
  name: "tasks",
  actions: {
    "tasks.list": action({
      summary: "List the tasks, all or a repository's",
      help: ["- repo: only that repository's tasks; tag: only tasks under that tag", "- Answers {tasks: TaskView[]}"].join("\n"),
      params: { repo: { type: "string", description: "Only its tasks" }, tag: TAG_FILTER },
      mutates: false,
      run: async (params, { cwd }) => {
        const tag = tagParam("tasks.list", params.tag);
        const repo = params.repo === undefined ? undefined : await primaryOf(params.repo, cwd);
        return { tasks: await Promise.all((await tasksIn(repo, tag)).map((record) => taskView(record))) };
      },
      // The finished ones as a count: a long history must not fill an agent's context.
      view: (result) => {
        const open = result.tasks.filter((task) => task.state === null || !isFinal(task.state));
        return card("action", "quiet", result.tasks.length === 0 ? "no tasks" : plural(result.tasks.length, "task"), {
          rows: [
            ...open.map((task) => ({ label: short(task.id), text: `${taskState(task)}  ${task.tag}  ${task.title}` })),
            ...(open.length < result.tasks.length ? [{ label: "finished", text: `${result.tasks.length - open.length}, not shown` }] : []),
          ],
        });
      },
    }),
    "tasks.get": action({
      summary: "Show one task",
      help: ["- Answers the task's TaskView: state, round, the agents (tier, model, thinking) each round ran with, their contexts.get handles (contextHandles), the actions it takes now", "- Refused (not_found) for an unknown or ambiguous id"].join("\n"),
      params: { id: ID },
      required: ["id"],
      mutates: false,
      run: async (params) => taskView(await findTask(params.id)),
      view: (result) => taskCard(result, `task ${short(result.id)}`),
    }),
    "tasks.timeline": action({
      summary: "Read a task's session as entries",
      help: ["- Poll with since = the last answer's next; default 0, from the start", "- Answers {entries, next}", "- Refused when since > 0 and the task has no session file yet"].join("\n"),
      params: { id: ID, since: { type: "integer", minimum: 0, description: "The cursor an earlier answer returned as next" } },
      required: ["id"],
      mutates: false,
      run: async (params) => taskTimeline(await findTask(params.id), params.since ?? 0),
    }),
    "tasks.diff": action({
      summary: "Diff a task's branch against where it branched off its target",
      help: ["- Answers {diff: the patch, files: {path, added, removed}[]}", "- Refused when the task has not started yet or its branch does not exist"].join("\n"),
      params: { id: ID },
      required: ["id"],
      mutates: false,
      run: async (params) => {
        const record = await findTask(params.id);
        const target = await taskMainBranch(record.sessionDir, record.sessionId);
        if (target === undefined) throw new FactoryError("refused", `task ${short(record.id)} has not started yet, so it has no diff`);
        if (!(await localBranchExists(record.repo, record.branch))) throw new FactoryError("refused", `the branch ${record.branch} of task ${short(record.id)} does not exist`);
        const base = await git(runCommand, record.repo, ["merge-base", `refs/heads/${record.branch}`, `refs/heads/${target}`]);
        const tree = await git(runCommand, record.repo, ["rev-parse", `refs/heads/${record.branch}^{tree}`]);
        const diff = await treeDiff(runCommand, record.repo, base, tree);
        const files = await diffFileCounts(runCommand, record.repo, base, tree);
        return { diff: diff.patch, files };
      },
      view: (result) => {
        if (result.files.length === 0) return card("action", "quiet", "no changes");
        const added = result.files.reduce((sum, file) => sum + file.added, 0);
        const removed = result.files.reduce((sum, file) => sum + file.removed, 0);
        return card("action", "quiet", `${plural(result.files.length, "file")}  +${added} -${removed}`, { rows: result.files.map((file) => ({ label: `+${file.added} -${file.removed}`, text: file.path })) });
      },
    }),
    "tasks.start": action({
      summary: "Start a task on its own branch, run in a pi-slot",
      help: [
        "- Branches off the branch checked out in the current directory; answers the task's TaskView once its runner is spawned",
        "- title: a conventional commit title (e.g. `feat: ...`); title and request must not be empty",
        `- tier by role: ${TASK_ROLES.map((role) => `${role} ${TASK_TIERS[role].join("|")}`).join("; ")}; default the last of coder's`,
        "  - mini for plain, local edits (a key, a label, a style value, a docs line); small when the change needs judgement",
        "- role: documenter for documentation, prompts, skills and pure writing; coder (default) for code",
        "- lane fast: a reduced prompt, no review, no gates in its rounds; merged on `gates` and `task_gates` (the tests its change reaches), red ones or a conflict go back to it; standard (default)",
        "- overrides: settings over the repository's stored ones, checked against the task settings",
        "- from: ids of ideas or decisions of the repo's brainstorm; tag default: the system user; thinking default: Pi's",
        "- Refused when the target branch is an open wave's branch (give the work to the wave with waves.add), or a tier's model is unavailable",
      ].join("\n"),
      params: {
        repo: REPO,
        title: { type: "string", description: "A short title of the task" },
        request: { type: "string", description: "The full, self-contained task for the task's agent" },
        overrides: { type: "object", description: "Task settings over the repository's stored ones", properties: schemaOf("task") },
        tag: { ...TAG, description: `${String(TAG.description)}. Default: the system user` },
        role: { type: "string", enum: [...TASK_ROLES], description: "The agent's role; default coder" },
        from: { type: "array", items: { type: "string" }, description: "Brainstorm ids this task comes from" },
        lane: { type: "string", enum: [...TASK_LANES], description: "The task's lane; default standard" },
        tier: {
          type: "string",
          enum: [...TIERS],
          description: "The agent's tier, allowed per role; default the last coder tier",
        },
        thinking: { type: "string", enum: [...THINKING_LEVELS], description: "Default Pi's" },
      },
      required: ["repo", "title", "request"],
      mutates: true,
      run: async (params, { cwd, signal, env, origin }) => {
        const title = requiredText("tasks.start", "title", params.title);
        requireConventionalTitle("tasks.start: title", title);
        const request = requiredText("tasks.start", "request", params.request);
        const { role, lane, tier, thinking } = params;
        const tag = tagParam("tasks.start", params.tag);
        const overrides = checkSettings(params.overrides, "task", "overrides.");
        const repo = await primaryOf(params.repo, cwd);
        const from = await fromParam(repo, params.from, origin ?? null);
        const stored = await loadSettings(repo);
        const resolved = resolveSettings([stored, overrides]);
        // DECISION GATE: Task coder and reviewer models: factory, from the resolved settings' role tiers; the supervisor's per-call tier and thinking level
        await requireModels({ coder: resolved.models[taskCoderTier(resolved, role ?? "coder", tier)], reviewer: roleModel(resolved, "reviewer") });
        const target = await checkedOutBranch(runCommand, cwd);
        await requireNoOpenWaveBranch(repo, target);
        // Again once the branch exists: a wave declared on the branch meanwhile (a racing `waves.start`) wins.
        const beforeRecord = (branch: string) => requireNoOpenWaveBranch(repo, branch);
        return taskView(await launchTask({ repo, title, request, overrides, target, role, lane, from, tier, thinking, tag, origin: origin ?? null, signal, env, beforeRecord }));
      },
      view: (result) => taskCard(result, `started task ${short(result.id)}`),
    }),
    "tasks.approve": action({
      summary: "Merge a task waiting for approve",
      help: ["- Answers the task's TaskView once its runner is merging", "- Refused unless the task is waiting_approve and not interrupted, or when its wave has left building; busy while its runner is still ending"].join("\n"),
      params: { id: ID },
      required: ["id"],
      mutates: true,
      run: async (params, { env }) => {
        const record = await findTask(params.id);
        await approveRestingTask(record, env);
        await pokeWaveOf(record, env);
        return taskView(record);
      },
      view: (result) => taskCard(result, `approved task ${short(result.id)}`),
    }),
    "tasks.retry": action({
      summary: "Run another round of a blocked, cancelled or interrupted task",
      help: [
        "- Answers the task's TaskView",
        "- Name the task by `id` or by `wave` and `key`, exactly one way",
        "- message: sent to the task after the retry, as tasks.message sends it",
        "- Refused in any other state, or when its wave has left building; busy while its runner is still ending",
      ].join("\n"),
      params: { id: ID, ...TASK_BY_KEY, message: { type: "string", description: "Sent to the task after the retry" } },
      mutates: true,
      run: async (params, { env }) => {
        const record = await findTask(await namedTaskId(params, "tasks.retry"));
        const message = params.message === undefined ? undefined : requiredText("tasks.retry", "message", params.message);
        await retryRestingTask(record, env);
        if (message === undefined) await pokeWaveOf(record, env);
        else await messageTask(record, message, env);
        return taskView(record);
      },
      view: (result) => decision(taskCard(result, ""), `retried task ${short(result.id)}`),
      decides: async (params) => taskCause(await namedTaskId(params, "tasks.retry")),
    }),
    "tasks.cancel": action({
      summary: "Stop a task",
      help: [
        "- Answers the task's TaskView",
        "- A wave's pending task (by its id; waves.get shows it): dropped, it counts as cancelled; the tasks whose after names it lose that key, the wave runner poked. Answers `{wave, key}`",
        "- Refused when the task is in a final state already; a pending task also when its wave is merged or cancelled, or it started meanwhile (cancel it by its task id once it runs)",
      ].join("\n"),
      params: { id: ID },
      required: ["id"],
      mutates: true,
      run: async (params, { env }) => {
        const record = await findTaskOrPending(params.id);
        if (isPending(record)) return cancelPendingWaveTask(record, env);
        await requireAction(record, await taskView(record), "tasks.cancel");
        await cancelTask(record, env);
        return taskView(record);
      },
      view: (result) =>
        "key" in result ? decision(waveCard(result.wave, ""), `cancelled task ${result.key} of wave ${result.wave.tag}`) : decision(taskCard(result, ""), `cancelled task ${short(result.id)}`),
      decides: (params) => taskCause(params.id),
    }),
    "tasks.remove": action({
      summary: "Delete a task's branch and record",
      help: [
        "- Without force, refuses when it would drop commits its target lacks or uncommitted changes",
        "- Answers {removed: the task id, dropped: what force dropped, or null}",
        "- Refused while it runs (cancel first), waits for an answer, or is done in a wave not yet merged or cancelled (waves.remove removes it with its wave)",
      ].join("\n"),
      params: { id: ID, force: { type: "boolean", description: "Also drop commits its target branch lacks and uncommitted changes" } },
      required: ["id"],
      mutates: true,
      run: async (params) => {
        const record = await findTask(params.id);
        return withTaskLock(
          record,
          (view) => requireAction(record, view, "tasks.remove"),
          async () => {
            const dropped = await droppedWork(record, params.force === true);
            await deleteTask(record);
            return { removed: record.id, dropped };
          },
        );
      },
      view: (result) => card("action", "quiet", `removed task ${short(result.removed)}`, { id: short(result.removed), rows: result.dropped ? [{ label: "dropped", text: result.dropped }] : [] }),
    }),
    "tasks.message": action({
      summary: "Send a task a message",
      help: [
        "- A resting task runs new rounds with it; a done task outside a wave too, merged as a new commit",
        "- A task in waiting_answer gets it as the answer to its question (same round); a running coder gets it as a follow-up",
        "- Name the task by `id` or by `wave` and `key`, exactly one way",
        "- Answers the task's TaskView",
        "- Refused before the task started, while it merges, when it is done in a wave (more work is waves.add), or when its wave has left building (but an answer to its question)",
      ].join("\n"),
      params: { id: ID, ...TASK_BY_KEY, text: { type: "string", description: "The message, not empty" } },
      required: ["text"],
      mutates: true,
      run: async (params, { env }) => {
        const record = await findTask(await namedTaskId(params, "tasks.message"));
        await messageTask(record, requiredText("tasks.message", "text", params.text), env);
        return taskView(record);
      },
      // A decision only when it answers a question or a block: `actionView` makes it one with the key it answers.
      view: (result, params) => ({ ...decision(taskCard(result, ""), `sent to task ${short(result.id)}`, params.text), kind: "action" }),
      decides: async (params) => taskCause(await namedTaskId(params, "tasks.message"), true),
    }),
    "tasks.wait": action({
      summary: "Wait until the watched tasks and waves rest or one needs attention, or the timeout passes",
      help: [
        "- A task or wave started from a Pi session reports back on its own; elsewhere block on tasks.wait instead of polling",
        "- Give exactly one of ids, tag and wave; ids may also name gate proofs",
        "- A task rests with no runner in waiting_approve, waiting_answer, blocked, done or cancelled, or interrupted; it needs attention resting and not done (a cancelled task of a watched wave left the wave and needs none)",
        "- A wave rests merged or cancelled; it needs attention blocked, interrupted, building with tasks that can never start while none of its tasks runs, or queued after a cancelled wave",
        "  - A queued wave that can still start keeps the wait going; its tasks resting while it builds, reviews or merges is not the end",
        "- Answers {tasks, waves, proofs, attention: ids needing attention, timedOut}",
        "- Refused (invalid) without exactly one of ids, tag and wave; not_found for an unknown id or wave",
      ].join("\n"),
      params: {
        ids: { type: "array", items: { type: "string" }, description: "Watch these tasks (ids or unique prefixes)" },
        tag: {
          ...TAG_FILTER,
          description: "Watch the tasks and waves under this tag, those started during the wait too",
        },
        wave: { type: "string", description: "Watch this wave and its tasks" },
        timeoutMs: { type: "integer", minimum: WAIT_TIMEOUT_MS.minimum, maximum: WAIT_TIMEOUT_MS.maximum, description: `How long to wait in ms. Default: ${WAIT_TIMEOUT_MS.default}` },
      },
      mutates: false,
      run: async (params, { signal }) => {
        const ids = stringsParam("tasks.wait", "ids", params.ids);
        const tag = tagParam("tasks.wait", params.tag);
        const { wave } = params;
        if ([ids, tag, wave].filter((given) => given !== undefined).length !== 1) throw new FactoryError("invalid", "tasks.wait needs exactly one of ids, tag and wave");
        const timeoutMs = params.timeoutMs ?? WAIT_TIMEOUT_MS.default;
        if (ids !== undefined) return waitForTasks(await watchedIds(ids), timeoutMs, signal);
        if (wave !== undefined) {
          const id = (await findWave(wave)).declaration.id;
          return waitForTasks(async () => ({ records: (await listTasks()).filter((record) => record.wave === id), waves: [await readWave(id)] }), timeoutMs, signal);
        }
        const group = tag as string;
        return waitForTasks(async () => ({ records: await tasksIn(undefined, group), waves: await listWaves({ tag: group }) }), timeoutMs, signal);
      },
      // One row per watched subject, then the cards of those that need attention: the agent reads them in full.
      view: (result, params) => {
        const wanted = new Set(result.attention);
        const proofs = result.proofs ?? [];
        const shownWaves = new Set(result.waves.map((wave) => wave.id));
        const rows = [
          ...result.waves.map((wave) => ({ label: `wave ${short(wave.id)}`, text: `${waveState(wave)}  ${wave.counts.done}/${wave.counts.total}  ${wave.tag}` })),
          ...result.tasks.filter((task) => task.wave === null || !shownWaves.has(task.wave)).map((task) => ({ label: `task ${short(task.id)}`, text: `${taskState(task)}  ${task.title}` })),
          ...proofs.map((proof) => ({ label: `proof ${short(proof.id)}`, text: `${proof.interrupted ? "interrupted" : proof.state}  ${proof.branch}` })),
        ];
        const timeout = params.timeoutMs ?? WAIT_TIMEOUT_MS.default;
        const title = result.timedOut ? `the wait timed out after ${Math.round(timeout / 1000)} s` : wanted.size > 0 ? `${wanted.size} need${wanted.size === 1 ? "s" : ""} a ruling` : rows.length === 0 ? "nothing to wait for" : "everything rests";
        return [
          card("action", wanted.size > 0 ? "attention" : "quiet", title, { rows }),
          ...result.waves.filter((wave) => wanted.has(wave.id)).map((wave) => waveCard(wave, `wave ${wave.tag}`, "attention")),
          ...result.tasks.filter((task) => wanted.has(task.id)).map((task) => taskCard(task, `task ${short(task.id)}`, "attention")),
          ...proofs.filter((proof) => wanted.has(proof.id)).map((proof) => proofCard(proof, `the gates of ${proof.branch}`, "attention")),
        ];
      },
    }),
    "tasks.update": action({
      summary: "Change a task of a wave: a pending one's title, after, model or body, a started one's body",
      help: [
        "- Name the task by `id` (waves.get shows it) or by `wave` and `key`, exactly one way",
        "- Give at least one of title, after, model or a body field; each given field replaces that field whole",
        "- Body: `request` for a text task; `change`, `contracts`, `tests` for a structured one; a field of the other kind is invalid",
        "- `after`: keys of the same wave; a cycle is invalid. `model`: a tier, checked against the wave's overrides",
        "- Pending task: one `update` event, the wave runner poked (a new `after` may let it start)",
        "- Started task: only body fields, while its wave is orchestrating or building and the task is not done, cancelled or merging; its coder is sent the changed parts of its text, old and new. The orchestrator is not told",
        "- Answers `{wave, key, changed, told, request?}`: `told` when a coder was sent the change; `request` is the task's markdown after the change, when its body changed",
        "- Refused: the wave is merged or cancelled; the task was dropped; title, after or model of a started task (add a task with waves.add); a task of no wave (use tasks.message); a started task in another wave stage or task state",
      ].join("\n"),
      params: {
        id: { ...ID, description: "The task, pending ones too; or name it by wave and key" },
        ...TASK_BY_KEY,
        title: { type: "string" },
        ...TASK_BODY_PROPERTIES,
        after: { type: "array", items: { type: "string" }, description: "Keys of the same wave" },
        model: { type: "string", enum: [...WAVE_TIERS], description: "The tier a task's coder runs on" },
      },
      mutates: true,
      repair: true,
      run: (params, { env }) => updateTask(params, env),
      view: (result, params) => {
        if (!result.changed) return decision(waveCard(result.wave, ""), `task ${result.key}: nothing changed`, undefined, []);
        const rows = [
          ...(params.title !== undefined ? [{ label: "title", text: params.title }] : []),
          ...(params.after !== undefined ? [{ label: "after", text: params.after.join(", ") || "none" }] : []),
          ...(params.model !== undefined ? [{ label: "model", text: params.model }] : []),
          ...(result.told ? [{ label: "coder", text: "told the changed parts" }] : []),
        ];
        return decision(waveCard(result.wave, ""), `updated task ${result.key} of wave ${result.wave.tag}`, result.request, rows);
      },
      decides: (params) => (params.id === undefined ? waveCause(params.wave) : taskCause(params.id)),
    }),
  },
});
