/**
 * The waves namespace: every `waves.*` action over the wave's steps (`wave-declare.ts`, `wave-update.ts`,
 * `wave-retry.ts`, `wave-cancel.ts`, `wave-remove.ts`, `wave-message.ts`); the answers of `views/wave-answers.ts`.
 * - `waves.start` parses the tag and the primary repo; it and `waves.update` hand the wave steps the plan's (`WAVE_PLAN_STEPS`)
 * - `waves.retry` hands `retryWave` the plan's step of its base (`waveRetryBase`): a plan's wave syncs the plan's target
 *   into its central branch before anything else, and a conflict blocks the wave
 */
import { arr, bool, oneOf, opt, str } from "@earendil-works/pi-schema";
import { action, namespace, primaryOf, REPO, TAG, tagParam, WAVE_ID, WAVE_TASK_ITEM } from "./action.ts";
import { THINKING_LEVELS } from "../answers.ts";
import { decision, waveCard, waveState, waveTableCard } from "../views/cards.ts";
import { card } from "../base/card.ts";
import { orchestratorQuestionCause, waveCause } from "../notify/decisions.ts";
import { WAVE_PLAN_STEPS, waveRetryBase } from "../plan/plan-store.ts";
import { settingsSchema } from "../base/settings.ts";
import { FactoryError, nonEmpty, plural, short } from "../base/util.ts";
import { waveFinal } from "../wave/wave-record.ts";
import { addWaveTasks, declareWave } from "../wave/wave-declare.ts";
import { cancelWave } from "../wave/wave-cancel.ts";
import { messageOrchestrator } from "../wave/wave-message.ts";
import { removeWaveWithTasks } from "../wave/wave-remove.ts";
import { findWave } from "../wave/wave-store.ts";
import { waveTable } from "../wave/wave-table.ts";
import { retryWave } from "../wave/wave-retry.ts";
import { updateWave } from "../wave/wave-update.ts";
import { listWaveAnswer, waveDetail } from "../views/wave-answers.ts";

export const WAVES = namespace({
  name: "waves",
  actions: {
    "waves.start": action({
      summary: "Declare a wave: tasks, a goal its orchestrator works out, or both, on one new branch off the target, reviewed and merged once",
      help: "- Branch: `<target>-<tag with / as ->`, cut off the target (a plan's central branch when plan is set, else the checked-out branch)\n- Needs tasks, a goal or both; each task starts once the tasks it names in after are done\n- With goal: the wave starts orchestrating; its orchestrator reads the code, writes contracts and the tasks beyond those given\n- With after: queued; its branch is cut and its tasks start once every wave in after has merged its tasks, on a stack commit holding the changes of those not yet merged; a conflict between them keeps it queued\n- Without after on a tip not known green: starts at once while its gate proof runs; its tasks start once the proof passed; a failing proof blocks it (`gates`) until waves.retry\n- With plan and without after: the plan's target is brought into its central branch first (fast-forward or one merge commit), so the wave branches off and proves that tip\n- Settings (rounds, models) are resolved once from the repository's over overrides and kept by the wave\n- Answers `{wave}`: the wave's view, stage queued or started\n- Refused (invalid): empty tag or title; a title not conventional; neither goal nor request; neither tasks nor goal; goal, specifications or contracts without plan; invalid tasks; a branch name git rejects\n- Refused: a repository not registered; a missing model; tasks whose files overlap with no after path between them; the branch exists and is not a cancelled wave's; merging the plan's target into its central branch conflicts (merge it by hand in the plan's worktree)",
      params: {
        repo: REPO,
        tag: { ...TAG, description: "Its tasks carry it" },
        title: str({ description: "Conventional commit form" }),
        request: opt(str({ description: "An extra instruction for the wave's reviewer beside the goal. Needed without a goal" })),
        tasks: opt(arr(WAVE_TASK_ITEM, { description: "With a goal: the tasks the wave starts with. model: small or big (default big), the coder's tier" })),
        goal: opt(str({ description: "Instead of or beside tasks; the orchestrator decides the tasks and their order. Needs plan" })),
        specifications: opt(arr(str(), { description: "Ids of the plan's specifications the wave serves, a link only. Needs plan" })),
        thinking: opt(oneOf(THINKING_LEVELS, { description: "The orchestrator's; default medium" })),
        plan: opt(str({ description: "The plan the wave works from" })),
        after: opt(arr(str(), { description: "By tag (the newest not cancelled) or id, same repository and target" })),
        contracts: opt(arr(str(), { description: "The coders work by them; core is added when it exists. Needs plan" })),
        overrides: opt(settingsSchema("wave")),
      },
      mutates: true,
      run: async (params, { cwd, env, origin }) => {
        tagParam("waves.start", params.tag);
        const repo = await primaryOf(params.repo, cwd);
        return declareWave({ ...params, repo }, { cwd, env, origin }, WAVE_PLAN_STEPS);
      },
      view: (result) => waveCard(result.wave, `${result.wave.stage === "queued" ? "declared" : "started"} wave ${result.wave.tag}`),
    }),
    "waves.add": action({
      summary: "Add tasks to a wave",
      help: "- after may name the wave's existing keys\n- A blocked or reviewing wave builds again\n- Pending tasks that can never start (a task they wait for was cancelled or removed) are dropped: they count as cancelled\n- Answers `{wave}`\n- Refused: a merged or cancelled wave; invalid tasks or a missing model; overlapping files as for waves.start",
      params: {
        id: WAVE_ID,
        tasks: arr(WAVE_TASK_ITEM, { description: "As for waves.start" }),
      },
      mutates: true,
      repair: true,
      run: (params, { env }) => addWaveTasks(params.id, params.tasks, env),
      // A decision only when it answers a rejection or a block: `actionView` makes it one with the key it answers.
      view: (result, params) => {
        const text = params.tasks.map((task) => `- **${task.key}**: ${task.title}`).join("\n");
        return { ...decision(waveCard(result.wave, ""), `added ${plural(params.tasks.length, "task")} to wave ${result.wave.tag}`, text), kind: "action" };
      },
      decides: (params) => waveCause(params.id, ["blocked"]),
    }),
    "waves.get": action({
      summary: "Show one wave with its tasks and agents",
      help: "- Answers `{wave, agents, unknown}`\n  - wave: declaration, stage, contracts, tasks (request as markdown, files, state, usage), counts, task reviews, reviews, merge, feedback, usage (its agents' runs summed)\n  - agents: AgentRow each (its run: origin, plan, wave id, task, time, usage; tag, its recorded launch); its id is the contexts.get handle\n  - unknown: `{kind, id, why}` of each agent whose usage is unknown (its session file or task record gone); cost and time in dollars and ms, unrounded, null when unknown\n- Refused (not_found): no wave matches id",
      params: { id: WAVE_ID },
      mutates: false,
      run: (params) => waveDetail(params.id),
      view: (result) => waveCard(result.wave, `wave ${result.wave.tag}`),
    }),
    "waves.table": action({
      summary: "Show a wave's table: one row per agent with its tokens, tools, time, cost and role figures, the sums by role and the wave's flow",
      help: "- A merged or cancelled wave answers the table kept when it ended; any other is computed now\n- Text: the agents as CSV, one line per agent (per tool columns tool_<name>_calls, tool_<name>_out_tokens, tool_<name>_in_tokens; empty cells for a tool it never called), then the sums by role; the flow and the note on estimated figures as rows\n- An orchestrator's call reads its own wave whatever it passes\n- Answers the WaveTable `{wave, tag, plan, at, rows, byRole, flow, estimated}`; costs in dollars and times in ms, unrounded, null when unknown\n- Refused (not_found): no wave matches wave",
      params: { wave: WAVE_ID },
      mutates: false,
      run: async (params) => waveTable((await findWave(params.wave)).declaration.id),
      view: (result) => waveTableCard(result),
    }),
    "waves.list": action({
      summary: "List waves with their orchestrators, plans' agents, factory tree and agents table",
      help: "- Default: the open waves and those whose last write, once ended, is within 24 hours; `all: true` the whole history\n- Filters repo, tag, origin, open combine; plan: every wave of that plan, ended or not; id: that one wave\n- With origin also the plans whose architect the session gave a turn, the session's agents outside its waves, and its brainstorm\n- With origin the header's cost and the agents' totals cover the session's whole history whatever the window: its ended waves outside the listing by their kept record, the plans of every one of its waves' stores, its tasks outside waves. id, plan, tag, repo narrow them\n- Header: cost the session's cost; perTask over the done tasks of the newest ≤10 ended plans (window `{kind: \"plans\", n: 10}`, plans and tasks their counts): cost and time the means of the tasks' own, allInCost the plans' whole cost over them, throughput the plans' durations over them\n- Agents: rows one window (`{kind: \"listed\", ms}` the last 24 hours, `{kind: \"all\"}` with all): every agent of the listed waves, plus each plan agent and agent outside a wave that is active or started within it; foot the rows by type; totals the session's runs by type, their costs summing to header.cost\n- Costs in dollars and times in ms, unrounded; null when unknown, and tree.unknown names each agent `{kind, id, why}` whose usage is unknown and each ended wave whose kept record could not be computed\n- Tree groups: now (work at it or waiting for a ruling), plans (brainstorm, open plans by plan name, open waves without a plan), history (ended plans, waves and tasks)\n- Answers `{version, waves, orchestrators, plans, tree: {header: {active, cost, perTask: {window, plans, tasks, cost, allInCost, time, throughput}}, now, plans, history, unknown}, agents: {rows, window, foot, totals}, brainstorm: {repo, store, logs, graph: {nodes, roots}} | null, workspaces}`; version: the answer's shape version, raised on a break (absent counts as 1), the nested brainstorm carries brainstorm.get's; brainstorm is null without origin or for an ordinary session; workspaces: the open workspaces of repo (every open one without repo), each a row of the tree's now\n- Refused (invalid): an empty origin or an invalid tag; (not_found) an unknown id",
      params: {
        repo: opt(str({ description: "Only this repository's waves" })),
        tag: opt(str({ description: "Only the waves under this tag" })),
        origin: opt(str({ description: "Only the waves this session declared" })),
        open: opt(bool({ description: "true: only the waves not merged or cancelled" })),
        id: opt(str({ description: "Only this wave: its id, a unique prefix of it or its tag (the newest not cancelled)" })),
        plan: opt(str({ description: "Only this plan store's waves, ended or not" })),
        all: opt(bool({ description: "true: also the waves last written more than 24 hours ago" })),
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
      help: "- A plan's wave: the plan's target is brought into its central branch first (fast-forward or one merge commit); a conflict blocks the wave (conflict) until merged by hand in the plan's worktree, and nothing more of the retry runs\n- Blocked with tasks not started or not finished: builds again; blocked otherwise: review and merge again from the rebase; blocked before its start: queued again; an orchestrator that ended without orchestration: its turn runs again\n- Blocked by a failed or interrupted gate proof: its branch moves to the target's tip, that tip is proven again, then it builds\n- Interrupted: resumes from its log\n- Also retries each interrupted task of the wave; a task's refusal keeps no other from its retry\n- Answers `{wave, commit, retried: task ids, refused: {id, why}[]}`; commit: the tip of the wave's target it works from\n- Refused: the wave is neither blocked nor interrupted",
      params: { id: WAVE_ID },
      mutates: true,
      run: (params, { env }) => retryWave(params.id, env, waveRetryBase),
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
      mutates: true,
      run: (params, { env }) => cancelWave(params.id, env),
      view: (result) => decision(waveCard(result.wave, ""), `cancelled wave ${result.wave.tag}`),
      decides: (params) => waveCause(params.id),
    }),
    "waves.remove": action({
      summary: "Delete a wave's record and its tasks",
      help: "- Tasks are removed as tasks.remove does; one with uncommitted work only with force\n- Its branch is deleted only when the wave is merged, or never started and empty, and no open wave holds it\n- Answers `{removed: id}`\n- Refused: the wave has a runner; one of its tasks is not removable; a wave comes after it (cancel or remove that first)",
      params: { id: WAVE_ID, force: opt(bool({ description: "Also drop its tasks' commits their target lacks and uncommitted changes" })) },
      mutates: true,
      run: (params) => removeWaveWithTasks(params.id, params.force === true),
      view: (result) => card("action", "quiet", `removed wave ${short(result.removed)}`, { id: short(result.removed) }),
    }),
    "waves.message": action({
      summary: "Send a message to a wave's orchestrator: an answer to its question, or unasked",
      help: "- A building or orchestrating wave's orchestrator takes a turn for it at once (an orchestrating wave without a task waits for this answer); any other reads it at the start of its next turn; a wave that reviews, merges or waits for approval answers with a notice instead\n- A requirement that changes what the wave builds is waves.update with goal\n- Answers `{wave, question}`: question is the orchestrator's open question it answers, null when none was open\n- Refused: empty text; a wave declared with tasks (no orchestrator); a merged or cancelled wave",
      params: {
        id: WAVE_ID,
        text: str({ description: "The message" }),
      },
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
        title: opt(str()),
        request: opt(str({ description: "An extra instruction for the wave's reviewer beside its goal" })),
        goal: opt(str({ description: "The new goal, whole" })),
        specifications: opt(arr(str(), { description: "Replace the specification ids; []: none" })),
        after: opt(arr(str(), { description: "Tags or ids of waves, replacing the old; []: none" })),
      },
      mutates: true,
      run: (params, { env }) => updateWave(params, env, WAVE_PLAN_STEPS),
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
