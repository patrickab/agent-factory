/**
 * The tasks namespace: every `tasks.*` action over the task's steps (`task-steps.ts`, `wave/wave-task-steps.ts`), the
 * change of a wave's task (`wave-update.ts`) and the supervisor's completion signal `tasks.wait` (`wave-wait.ts`).
 * - `tasks.retry`, `tasks.cancel` and `tasks.message` name their task by `id`, or by `wave` and its `key` or `id` (`namedTaskId`)
 * - `tasks.message` to a wave's pending task is queued until it starts (`queueMessage`)
 * - `tasks.message` and `tasks.retry`'s message go as the call's sender (`ActionContext.sender`)
 * - `tasks.start` checks its params here; `startLoneTask` checks its models and target and launches it
 * - A session file is parsed again only when it changed (`sessionSummary`)
 */
import { arr, bool, int, oneOf, opt, str } from "@earendil-works/pi-schema";
import { action, ID, namespace, primaryOf, REPO, TAG, TAG_FILTER, tagParam, WAIT_TIMEOUT_MS } from "./action.ts";
import { TASK_ROLES, THINKING_LEVELS, TIERS } from "../answers.ts";
import { decision, proofCard, taskCard, taskState, waveCard, waveState } from "../views/cards.ts";
import { card } from "../base/card.ts";
import type { RunnerEnv } from "../base/spawn.ts";
import { requireConventionalTitle } from "../task/commitmsg.ts";
import { taskCause, waveCause } from "../notify/decisions.ts";
import { settingsSchema, TASK_TIERS, WAVE_TIERS } from "../base/settings.ts";
import { isFinal } from "../task/state.ts";
import { TASK_BODY_PROPERTIES } from "../task/task-shape.ts";
import { taskDiff } from "../task/task-steps.ts";
import { taskTimeline, tasksIn } from "../task/task-views.ts";
import { fromParam } from "../plan/brainstorm.ts";
import {
  cancelCheckedTask,
  cancelPendingWaveTask,
  findTask,
  findTaskOrPending,
  isPending,
  messageTask,
  namedTaskId,
  queueMessage,
  removeTask,
  retryTask,
  startLoneTask,
} from "../wave/wave-task-steps.ts";
import { FactoryError, nonEmpty, plural, short } from "../base/util.ts";
import { findWave } from "../wave/wave-store.ts";
import { updateTask } from "../wave/wave-update.ts";
import { taskView } from "../wave/wave-views.ts";
import { waitForTasks, watchedIds, watchedNothing, watchedTag, watchedWave, type WatchedWorkspaces } from "../wave/wave-wait.ts";
import { findWorkspace, workspaceView } from "../workspace/workspaces.ts";
import { resumeLand } from "../workspace/workspace-land.ts";
import { resumeReview } from "../workspace/workspace-review.ts";

/** A text param that must not be empty. */
function requiredText(action: string, key: string, value: string): string {
  const text = nonEmpty(value);
  if (text === undefined) throw new FactoryError("invalid", `${action} needs a ${key} that is not empty`);
  return text;
}

/** The workspaces `ids` name (exact ids resolved once); reading one resumes its interrupted land or review first. */
async function watchedWorkspaces(ids: string[], env: RunnerEnv): Promise<WatchedWorkspaces> {
  const exactIds = await Promise.all(ids.map(async (id) => (await findWorkspace(id)).id));
  const read = async (id: string) => {
    const record = await findWorkspace(id);
    if (record.state === "landing") await resumeLand(record, env);
    if (record.state === "reviewing") await resumeReview(record, env);
    return workspaceView(await findWorkspace(id));
  };
  return { ids: exactIds, read };
}

const TASK_BY_KEY = {
  wave: opt(str({ description: "With key, or with id: the task of that wave whose key or id it is" })),
  key: opt(str({ description: "A task's key in its wave" })),
};

export const TASKS = namespace({
  name: "tasks",
  actions: {
    "tasks.list": action({
      summary: "List the tasks, all or a repository's",
      help: ["- repo: only that repository's tasks; tag: only tasks under that tag", "- Answers {tasks: TaskView[]}"].join("\n"),
      params: { repo: opt(str({ description: "Only its tasks" })), tag: opt(TAG_FILTER) },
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
      mutates: false,
      run: async (params) => taskView(await findTask(params.id)),
      view: (result) => taskCard(result, `task ${short(result.id)}`),
    }),
    "tasks.timeline": action({
      summary: "Read a task's session as entries",
      help: ["- Poll with since = the last answer's next; default 0, from the start", "- Answers {entries, next}", "- Refused when since > 0 and the task has no session file yet"].join("\n"),
      params: { id: ID, since: opt(int({ minimum: 0, description: "The cursor an earlier answer returned as next" })) },
      mutates: false,
      run: async (params) => taskTimeline(await findTask(params.id), params.since ?? 0),
    }),
    "tasks.diff": action({
      summary: "Diff a task's branch against where it branched off its target",
      help: ["- Answers {diff: the patch, files: {path, added, removed}[]}", "- Refused when the task has not started yet or its branch does not exist"].join("\n"),
      params: { id: ID },
      mutates: false,
      run: async (params) => taskDiff(await findTask(params.id)),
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
        "- Runs in the fast lane: a reduced prompt, no review, no gates in its rounds; merged on `gates` and `task_gates` (the tests its change reaches), red ones or a conflict go back to it",
        "- overrides: settings over the repository's stored ones, checked against the task settings",
        "- from: ids of ideas or decisions of the repo's brainstorm; tag default: the system user; thinking default: Pi's",
        "- Refused when the target branch is an open wave's branch (give the work to the wave with waves.add), or a tier's model is unavailable",
      ].join("\n"),
      params: {
        repo: REPO,
        title: str({ description: "A short title of the task" }),
        request: str({ description: "The full, self-contained task for the task's agent" }),
        overrides: opt({ ...settingsSchema("task"), description: "Task settings over the repository's stored ones" }),
        tag: opt({ ...TAG, description: `${String(TAG.description)}. Default: the system user` }),
        role: opt(oneOf(TASK_ROLES, { description: "The agent's role; default coder" })),
        from: opt(arr(str(), { description: "Brainstorm ids this task comes from" })),
        tier: opt(oneOf(TIERS, { description: "The agent's tier, allowed per role; default the last coder tier" })),
        thinking: opt(oneOf(THINKING_LEVELS, { description: "Default Pi's" })),
      },
      mutates: true,
      run: async (params, { cwd, signal, env, origin }) => {
        const title = requiredText("tasks.start", "title", params.title);
        requireConventionalTitle("tasks.start: title", title);
        const request = requiredText("tasks.start", "request", params.request);
        const { role, tier, thinking } = params;
        const tag = tagParam("tasks.start", params.tag);
        const overrides = params.overrides ?? {};
        const repo = await primaryOf(params.repo, cwd);
        const from = await fromParam(repo, params.from, origin ?? null);
        return startLoneTask({ repo, title, request, overrides, cwd, role, from, tier, thinking, tag, origin: origin ?? null, signal, env });
      },
      view: (result) => taskCard(result, `started task ${short(result.id)}`),
    }),
    "tasks.retry": action({
      summary: "Run another round of a blocked, cancelled or interrupted task",
      help: [
        "- Answers the task's TaskView",
        "- Name the task by `id` or by `wave` and `key`, exactly one way",
        "- message: sent to the task after the retry, as tasks.message sends it",
        "- Refused in any other state, or when its wave has left building; busy while its runner is still ending",
      ].join("\n"),
      params: { id: opt(ID), ...TASK_BY_KEY, message: opt(str({ description: "Sent to the task after the retry" })) },
      mutates: true,
      run: async (params, { env, sender }) => {
        const record = await findTask(await namedTaskId(params, "tasks.retry"));
        const message = params.message === undefined ? undefined : requiredText("tasks.retry", "message", params.message);
        await retryTask(record, message, env, sender);
        return taskView(record);
      },
      view: (result) => decision(taskCard(result, ""), `retried task ${short(result.id)}`),
      decides: async (params) => taskCause(await namedTaskId(params, "tasks.retry")),
    }),
    "tasks.cancel": action({
      summary: "Stop a task",
      help: [
        "- Name the task by `id` or by `wave` and `key`, exactly one way",
        "- Answers the task's TaskView",
        "- A wave's pending task: dropped, it counts as cancelled; the tasks whose after names it lose that key, the wave runner poked. Answers `{wave, key, waited}`: waited, the keys of the tasks that lost it",
        "- Refused when the task is in a final state already; a pending task also when its wave is merged or cancelled, or it started meanwhile (cancel it again once it runs)",
      ].join("\n"),
      params: { id: opt(ID), ...TASK_BY_KEY },
      mutates: true,
      run: async (params, { env }) => {
        const record = await findTaskOrPending(await namedTaskId(params, "tasks.cancel"));
        if (isPending(record)) return cancelPendingWaveTask(record, env);
        await cancelCheckedTask(record, env);
        return taskView(record);
      },
      view: (result) => {
        if (!("key" in result)) return decision(taskCard(result, ""), `cancelled task ${short(result.id)}`);
        const waited = result.waited.length === 0 ? undefined : `tasks that waited for it, their after without it: ${result.waited.join(", ")}`;
        return decision(waveCard(result.wave, ""), `cancelled task ${result.key} of wave ${result.wave.tag}`, waited);
      },
      decides: async (params) => taskCause(await namedTaskId(params, "tasks.cancel")),
    }),
    "tasks.remove": action({
      summary: "Delete a task's branch and record",
      help: [
        "- Without force, refuses when it would drop commits its target lacks or uncommitted changes",
        "- Answers {removed: the task id, dropped: what force dropped, or null}",
        "- Refused while it runs (cancel first), waits for an answer, or is done in a wave not yet merged or cancelled (waves.remove removes it with its wave)",
      ].join("\n"),
      params: { id: ID, force: opt(bool({ description: "Also drop commits its target branch lacks and uncommitted changes" })) },
      mutates: true,
      run: async (params) => removeTask(await findTask(params.id), params.force === true),
      view: (result) => card("action", "quiet", `removed task ${short(result.removed)}`, { id: short(result.removed), rows: result.dropped ? [{ label: "dropped", text: result.dropped }] : [] }),
    }),
    "tasks.message": action({
      summary: "Send a task a message",
      help: [
        "- A resting task runs new rounds with it; a done task outside a wave too, merged as a new commit",
        "- A task in waiting_answer gets it as the answer to its question (same round); a running coder gets it as a follow-up",
        "- A wave's task that has not started: the message is queued and delivered once it starts. Answers `{wave, key, queued}`",
        "- Name the task by `id` or by `wave` and `key`, exactly one way",
        "- Answers the task's TaskView",
        "- Refused while it merges, when it is done in a wave (more work is waves.add), or when its wave has left building (but an answer to its question)",
      ].join("\n"),
      params: { id: opt(ID), ...TASK_BY_KEY, text: str({ description: "The message, not empty" }) },
      mutates: true,
      run: async (params, { env, sender }) => {
        const found = await findTaskOrPending(await namedTaskId(params, "tasks.message"));
        const text = requiredText("tasks.message", "text", params.text);
        if (isPending(found)) return queueMessage(found, text, env, sender);
        await messageTask(found, text, env, sender);
        return taskView(found);
      },
      // A decision only when it answers a question or a block: `actionView` makes it one with the key it answers.
      view: (result, params) => {
        if ("queued" in result) return { ...decision(waveCard(result.wave, ""), `queued for task ${result.key} of wave ${result.wave.tag}, delivered once it starts`, params.text), kind: "action" };
        return { ...decision(taskCard(result, ""), `sent to task ${short(result.id)}`, params.text), kind: "action" };
      },
      decides: async (params) => taskCause(await namedTaskId(params, "tasks.message"), true),
    }),
    "tasks.wait": action({
      summary: "Wait until the watched tasks and waves rest or one needs attention, or the timeout passes",
      help: [
        "- A task or wave started from a Pi session reports back on its own; elsewhere block on tasks.wait instead of polling",
        "- Give at most one of ids, tag and wave, and `workspaces` alone or beside it; ids may also name gate proofs",
        "- A workspace rests when it is neither landing nor reviewing; its view (`lastLand`, `review`) is in `workspaces`. A land or review interrupted by a restart starts again first",
        "- A task rests with no runner in waiting_answer, blocked, done or cancelled, or interrupted; it needs attention resting and not done (a cancelled task of a watched wave left the wave and needs none)",
        "- A wave rests merged or cancelled; it needs attention blocked, interrupted, building with tasks that can never start while none of its tasks runs, or queued after a cancelled wave",
        "  - A queued wave that can still start keeps the wait going; its tasks resting while it builds, reviews or merges is not the end",
        "- Answers {tasks, waves, proofs, workspaces, attention: ids needing attention, timedOut}; proofs and workspaces only when watched",
        "- Refused (invalid) without one of ids, tag, wave and workspaces, or with more than one of ids, tag and wave; not_found for an unknown id, wave or workspace",
      ].join("\n"),
      params: {
        ids: opt(arr(str({ minLength: 1 }), { description: "Watch these tasks (ids or unique prefixes)" })),
        tag: opt({ ...TAG_FILTER, description: "Watch the tasks and waves under this tag, those started during the wait too" }),
        wave: opt(str({ description: "Watch this wave and its tasks" })),
        workspaces: opt(arr(str({ minLength: 1 }), { description: "Watch these workspaces (ids or unique prefixes) until none lands or reviews" })),
        timeoutMs: opt(int({ minimum: WAIT_TIMEOUT_MS.minimum, maximum: WAIT_TIMEOUT_MS.maximum, description: `How long to wait in ms. Default: ${WAIT_TIMEOUT_MS.default}` })),
      },
      mutates: false,
      run: async (params, { signal, env }) => {
        const tag = tagParam("tasks.wait", params.tag);
        const { ids, wave } = params;
        const taskWatches = [ids, tag, wave].filter((given) => given !== undefined).length;
        if (taskWatches > 1 || (taskWatches === 0 && params.workspaces === undefined)) throw new FactoryError("invalid", "tasks.wait needs one of ids, tag and wave, or workspaces, and at most one of ids, tag and wave");
        const timeoutMs = params.timeoutMs ?? WAIT_TIMEOUT_MS.default;
        const workspaces = params.workspaces === undefined ? undefined : await watchedWorkspaces(params.workspaces, env ?? process.env);
        const watched = ids !== undefined ? await watchedIds(ids) : wave !== undefined ? watchedWave((await findWave(wave)).declaration.id) : tag !== undefined ? watchedTag(tag) : watchedNothing;
        return waitForTasks(watched, timeoutMs, signal, workspaces);
      },
      // One row per watched subject, then the cards of those that need attention: the agent reads them in full.
      view: (result, params) => {
        const wanted = new Set(result.attention);
        const proofs = result.proofs ?? [];
        const shownWaves = new Set(result.waves.map((wave) => wave.id));
        const rows = [
          ...(result.workspaces ?? []).map((workspace) => ({ label: `workspace ${short(workspace.id)}`, text: `${workspace.state}  ${workspace.title}` })),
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
        id: opt({ ...ID, description: "The task, pending ones too; or name it by wave and key" }),
        ...TASK_BY_KEY,
        title: opt(str()),
        ...TASK_BODY_PROPERTIES,
        after: opt(arr(str(), { description: "Keys of the same wave" })),
        model: opt(oneOf(WAVE_TIERS, { description: "The tier a task's coder runs on" })),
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
      // An action naming its task neither way is refused by its run; its cause read before is none (`causeOf`).
      decides: (params) => (params.id === undefined ? waveCause(params.wave ?? "") : taskCause(params.id)),
    }),
  },
});
