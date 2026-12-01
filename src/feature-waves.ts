/** The waves: a planned set of tasks on one branch, reviewed and merged once (`wave-start.ts`, `core-waves.ts`, `wave-views.ts`). */
import { card, decision, waveCard, waveState } from "./cards.ts";
import { plural } from "./agent-view.ts";
import type { Params } from "./core-shared.ts";
import { WAVE_HANDLERS } from "./core-waves.ts";
import { type SessionCost, WAVE_VIEW_HANDLERS } from "./wave-views.ts";
import { WAVE_START_HANDLERS } from "./wave-start.ts";
import { waveCause } from "./decisions.ts";
import { feature, REPO, spec, TAG, WAVE_ID, WAVE_TASK_ITEM } from "./feature.ts";
import { schemaOf } from "./settings.ts";
import type { Handlers } from "./feature.ts";
import { THINKING_LEVELS, waveFinal, type WaveView } from "./waves.ts";
import { dollars, short } from "./util.ts";

export const WAVES = feature({
  name: "waves",
  actions: {
    "waves.start": spec(
      "Declare a wave: a set of tasks, a goal its orchestrator works out, or a goal with its first tasks, on one new branch (<target>-<tag with / as ->) off the target, the factory starts each task once the tasks it waits for (after) are done. With after (waves it waits for): queued, its branch cut and its tasks started once every one of them has merged its tasks, on a stack commit holding the changes of those not yet merged (a conflict between them keeps the wave queued until its stack is merged); answers {wave}",
      {
        repo: REPO,
        tag: { ...TAG, description: "The wave's tag (its tasks carry it): segments of A-Z a-z 0-9 . _ @ + - joined by /" },
        title: { type: "string", description: "A short title of the wave" },
        request: { type: "string", description: "The reviewer's instructions for the wave's whole diff" },
        tasks: {
          type: "array",
          description:
            "The wave's tasks: key unique in the wave (A-Z a-z 0-9 . _ -), title, a body: either request (one full, self-contained text for the coder) or change with tests (and contracts, facts), after: keys this task waits for, model: \"small\" or \"big\", which of the wave's models this task's coder runs with (default big; the reviewer's stays the wave's). With a goal: the tasks the wave starts with, the orchestrator adds the rest",
          items: WAVE_TASK_ITEM,
        },
        goal: { type: "string", description: "Instead of or beside tasks: the requirements and constraints, no steps, order or split. The orchestrator decides the tasks (beyond those given) and their order; a requirement that needs another wave first it tells the supervisor with ask_supervisor. The wave starts orchestrating: the wave's orchestrator reads the code and writes its contracts and tasks. Needs plan" },
        goals: { type: "array", items: { type: "string" }, description: "The ids of the plan file's goals the wave serves (plans.write), with tasks or a goal; a link only. Needs plan; refused when the plan has no plan file, invalid for an id it lacks" },
        thinking: { type: "string", enum: [...THINKING_LEVELS], description: "The thinking level of the wave's orchestrator when it orchestrates the wave (low, medium, high); absent: medium" },
        plan: { type: "string", description: "The memory_store path of the plan the wave works from" },
        after: {
          type: "array",
          items: { type: "string" },
          description:
            "Waves this one waits for, by tag (the newest not cancelled) or id, of the same repository and target: the wave is queued and starts once every one has merged its tasks; the ones not yet merged are its stack: it starts on a commit holding their changes, and reviews only after they are merged",
        },
        mergeOnly: {
          type: "array",
          items: { type: "string" },
          description:
            "Tags or ids of waves in after that this one starts without waiting for: it starts on the target's tip, starts its tasks only once they merged their tasks (its branch cut again on a stack commit of their change), and reviews and merges only after they merged",
        },
        contracts: {
          type: "array",
          items: { type: "string" },
          description:
            "Contracts (memory-store directories run/contract/<name>/ or documents run/contract/<name>.md in plan) the wave's coders work by; core is added when it exists. Needs plan and memory-store on PATH",
        },
        overrides: { type: "object", description: "Settings over the repository's stored ones: merge = the wave's (review: wait for approve)", properties: schemaOf("wave") },
      },
      ["repo", "tag", "title", "request"],
      true,
      (_params, result: { wave: WaveView }) => waveCard(result.wave, `${result.wave.stage === "queued" ? "declared" : "started"} wave ${result.wave.tag}`),
    ),
    "waves.add": spec(
      "Add tasks to a wave (after may name its existing keys); a rejected, blocked, reviewing or waiting_approve wave builds again. Pending tasks that can never start (a task they wait for was cancelled or removed) are dropped: they count as cancelled. Answers {wave}",
      {
        id: WAVE_ID,
        tasks: { type: "array", description: "Tasks as for waves.start: key, title, request or change with tests, after?, model? (\"small\" or \"big\", default big)", items: WAVE_TASK_ITEM },
      },
      ["id", "tasks"],
      true,
      // A decision only when it answers a rejection or a block: `actionView` makes it one with the key it answers.
      (params, result: { wave: WaveView }) => {
        const added = Array.isArray(params.tasks) ? params.tasks.map((task) => task as Params) : [];
        const text = added.map((task) => `- **${String(task.key)}**: ${String(task.title)}`).join("\n");
        return { ...decision(waveCard(result.wave, ""), `added ${plural(added.length, "task")} to wave ${result.wave.tag}`, text), kind: "action" };
      },
      (params) => waveCause(params.id, ["rejected", "blocked"]),
    ),
    "waves.get": spec("One wave: declaration, stage, contracts, tasks with request (the task's text as markdown), files, state and usage, counts, reviews, merge, usage; and its agents (AgentRow each with its recorded launch). Answers {wave, agents}", { id: WAVE_ID }, ["id"], false, (_params, result: { wave: WaveView }) =>
      waveCard(result.wave, `wave ${result.wave.tag}`),
    ),
    "sessions.cost": spec(
      "What the factory spent for a Pi session, in dollars: the waves it declared (their tasks, reviewers, advisors and scouts), the tasks it started outside a wave, the planners it gave a turn with their architects, the scouts it sent. Answers {cost, waves, tasks, planners, scouts}",
      { origin: { type: "string", description: "The session's id. Default: the calling session" } },
      [],
      false,
      (_params, result: SessionCost) => card("action", "quiet", `${dollars(result.cost)} spent by the factory`, { cost: Math.round(result.cost * 100) }),
    ),
    "waves.list": spec(
      "Every wave, or the repository's, or those under a tag, or a session's, or the open ones (filters combine), the orchestrators of those waves and the planners of their plans with their architects (with origin also the planners the session gave a turn), the factory tree of them with the planned entries of their execution plans, and the agents table (with origin also the session's agents outside its waves), and with origin the brainstorm of the session (brainstorm.open marks it; null for an ordinary session or without origin). Answers {waves, orchestrators, planners, tree: {header, rows}, agents: {rows, foot}, brainstorm: {repo, store, logs, tree} | null}",
      {
        repo: { type: "string", description: "Only the waves of this repository" },
        tag: { type: "string", description: "Only the waves whose tag is this one or lies under it" },
        origin: { type: "string", description: "Only the waves this Pi session (its id) declared" },
        open: { type: "boolean", description: "true: only the waves not merged or cancelled" },
      },
      [],
      false,
      // The finished ones as a count: a long history must not fill an agent's context.
      (_params, result: { waves: WaveView[] }) => {
        const open = result.waves.filter((wave) => !waveFinal(wave.stage));
        return card("action", "quiet", result.waves.length === 0 ? "no waves" : plural(result.waves.length, "wave"), {
          rows: [
            ...open.map((wave) => ({ label: wave.tag, text: `${waveState(wave)}  ${wave.counts.done}/${wave.counts.total}  ${short(wave.id)}  ${wave.title}` })),
            ...(open.length < result.waves.length ? [{ label: "merged or cancelled", text: `${result.waves.length - open.length}, not shown` }] : []),
          ],
        });
      },
    ),
    "waves.retry": spec(
      "Run a blocked or interrupted wave again: a blocked wave with tasks not started or not finished builds again (starts them), else review and merge from the rebase on; an interrupted one resumes from its log; also retries each interrupted task of the wave. Answers {wave, retried, refused}",
      { id: WAVE_ID },
      ["id"],
      true,
      (_params, result: { wave: WaveView; retried?: string[]; refused?: { id: string; why: string }[] }) => {
        const lines = [...(result.retried ?? []).map((id) => `- retried task ${short(id)}`), ...(result.refused ?? []).map((task) => `- refused task ${short(task.id)}: ${task.why}`)];
        return decision(waveCard(result.wave, ""), `retried wave ${result.wave.tag}`, ...(lines.length > 0 ? [lines.join("\n")] : []));
      },
      (params) => waveCause(params.id),
    ),
    "waves.approve": spec("Merge a wave waiting for approve (its merge setting is review). Answers {wave}", { id: WAVE_ID }, ["id"], true, (_params, result: { wave: WaveView }) =>
      waveCard(result.wave, `approved wave ${result.wave.tag}`),
    ),
    "waves.cancel": spec(
      "Stop a wave: cancel its tasks that are not done or cancelled, stop its runner; its branch stays. Answers {wave}",
      { id: WAVE_ID },
      ["id"],
      true,
      (_params, result: { wave: WaveView }) => decision(waveCard(result.wave, ""), `cancelled wave ${result.wave.tag}`),
      (params) => waveCause(params.id),
    ),
    "waves.remove": spec(
      "Delete a wave's record, its tasks (as tasks.remove does) and a review worktree a block left (one holding uncommitted changes only with force); its branch only when the wave is merged. Refused while the wave or one of its tasks runs. Answers {removed: id}",
      { id: WAVE_ID, force: { type: "boolean", description: "Also drop commits its target branch lacks and uncommitted changes" } },
      ["id"],
      true,
      (_params, result: { removed: string }) => card("action", "quiet", `removed wave ${short(result.removed)}`, { id: short(result.removed) }),
    ),
  },
  get handlers(): Handlers {
    return { ...WAVE_START_HANDLERS, ...WAVE_HANDLERS, ...WAVE_VIEW_HANDLERS };
  },
  toolBlurb:
    '"tasks.start" one self-contained task; "waves.start" a planned set of tasks (after = keys a task waits for) on one branch, each task reviewed, then the whole, merged once; its after = tags or ids of waves it waits for: it stays queued until they have merged their tasks.',
});
