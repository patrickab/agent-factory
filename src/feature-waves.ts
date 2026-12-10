/** The waves: a planned set of tasks on one branch, reviewed and merged once (`wave-start.ts`, `core-waves.ts`, `wave-views.ts`). */
import { card, decision, waveCard, waveState } from "./cards.ts";
import { plural } from "./agent-view.ts";
import type { Params } from "./core-shared.ts";
import { WAVE_HANDLERS } from "./core-waves.ts";
import { type SessionCost, WAVE_VIEW_HANDLERS } from "./wave-views.ts";
import { WAVE_START_HANDLERS } from "./wave-start.ts";
import { waveCause } from "./decisions.ts";
import { feature, repair, REPO, spec, TAG, WAVE_ID, WAVE_TASK_ITEM } from "./feature.ts";
import { schemaOf } from "./settings.ts";
import type { Handlers } from "./feature.ts";
import { THINKING_LEVELS, waveFinal, type WaveView } from "./waves.ts";
import { dollars, short } from "./util.ts";

export const WAVES = feature({
  name: "waves",
  actions: {
    "waves.start": repair(spec(
      { summary: "Declare a wave: tasks, a goal its orchestrator works out, or both, on one new branch off the target, reviewed and merged once", help: "- Branch: `<target>-<tag with / as ->`, cut off the target (a plan's central branch when plan is set, else the checked-out branch)\n- Needs tasks, a goal or both; each task starts once the tasks it names in after are done\n- With goal: the wave starts orchestrating; its orchestrator reads the code, writes contracts and the tasks beyond those given\n- With after: queued; its branch is cut and its tasks start once every wave in after has merged its tasks, on a stack commit holding the changes of those not yet merged; a conflict between them keeps it queued\n- Without after on a tip not known green: starts at once while its gate proof runs; its tasks start once the proof passed; a failing proof blocks it (`gates`) until waves.retry\n- With plan and without after: the plan's target is brought into its central branch first (fast-forward or one merge commit), so the wave branches off and proves that tip\n- Settings (rounds, review, models) are resolved once from the repository's over overrides and kept by the wave\n- Answers `{wave}`: the wave's view, stage queued or started\n- Refused (invalid): empty tag or title; a title not conventional; neither goal nor request; neither tasks nor goal; goal, specifications or contracts without plan; invalid tasks; a branch name git rejects\n- Refused: a repository not registered; a missing model; tasks whose files overlap with no after path between them; the branch exists and is not a cancelled wave's; merging the plan's target into its central branch conflicts (merge it by hand in the plan's worktree)" },
      {
        repo: REPO,
        tag: { ...TAG, description: "Its tasks carry it" },
        title: { type: "string", description: "Conventional commit form" },
        request: { type: "string", description: "An extra instruction for the wave's reviewer beside the goal. Needed without a goal" },
        tasks: {
          type: "array",
          description:
            "With a goal: the tasks the wave starts with. model: small or big (default big), the coder's tier",
          items: WAVE_TASK_ITEM,
        },
        goal: { type: "string", description: "Instead of or beside tasks; the orchestrator decides the tasks and their order. Needs plan" },
        specifications: { type: "array", items: { type: "string" }, description: "Ids of the plan's specifications the wave serves, a link only. Needs plan" },
        thinking: { type: "string", enum: [...THINKING_LEVELS], description: "The orchestrator's; default medium" },
        plan: { type: "string", description: "The plan the wave works from" },
        after: {
          type: "array",
          items: { type: "string" },
          description:
            "By tag (the newest not cancelled) or id, same repository and target",
        },
        contracts: {
          type: "array",
          items: { type: "string" },
          description:
            "The coders work by them; core is added when it exists. Needs plan",
        },
        overrides: { type: "object", properties: schemaOf("wave") },
      },
      ["repo", "tag", "title"],
      true,
      (_params, result: { wave: WaveView }) => waveCard(result.wave, `${result.wave.stage === "queued" ? "declared" : "started"} wave ${result.wave.tag}`),
    )),
    "waves.add": repair(spec(
      { summary: "Add tasks to a wave", help: "- after may name the wave's existing keys\n- A blocked or reviewing wave builds again\n- Pending tasks that can never start (a task they wait for was cancelled or removed) are dropped: they count as cancelled\n- Answers `{wave}`\n- Refused: a merged or cancelled wave; invalid tasks or a missing model; overlapping files as for waves.start" },
      {
        id: WAVE_ID,
        tasks: { type: "array", description: "As for waves.start", items: WAVE_TASK_ITEM },
      },
      ["id", "tasks"],
      true,
      // A decision only when it answers a rejection or a block: `actionView` makes it one with the key it answers.
      (params, result: { wave: WaveView }) => {
        const added = Array.isArray(params.tasks) ? params.tasks.map((task) => task as Params) : [];
        const text = added.map((task) => `- **${String(task.key)}**: ${String(task.title)}`).join("\n");
        return { ...decision(waveCard(result.wave, ""), `added ${plural(added.length, "task")} to wave ${result.wave.tag}`, text), kind: "action" };
      },
      (params) => waveCause(params.id, ["blocked"]),
    )),
    "waves.get": spec({ summary: "Show one wave with its tasks and agents", help: "- Answers `{wave, agents, unknown}`\n  - wave: declaration, stage, contracts, tasks (request as markdown, files, state, usage), counts, task reviews, reviews, merge, feedback, usage (its agents' runs summed)\n  - agents: AgentRow each (its run: origin, plan, wave id, task, time, usage; tag, its recorded launch); its id is the contexts.get handle\n  - unknown: `{kind, id, why}` of each agent whose usage is unknown (its session file or task record gone); cost and time in dollars and ms, unrounded, null when unknown\n- Refused (not_found): no wave matches id" }, { id: WAVE_ID }, ["id"], false, (_params, result: { wave: WaveView }) =>
      waveCard(result.wave, `wave ${result.wave.tag}`),
    ),
    "sessions.cost": spec(
      { summary: "What the factory spent for a Pi session, in dollars", help: "- The cost of every run counted for the session: the waves it declared (their orchestrators, reviewers, task agents and scouts), the tasks it started outside a wave (their agents, reviewers and scouts), the plan agents (architect, plan scouts) of every store one of its waves names or whose architect it gave a turn, the scouts it sent\n- Answers `{cost, waves, tasks, plans, scouts, unknown}`: dollars unrounded, null when no run of the part is known; unknown: `{kind, id, why}` of each run of unknown usage, never summed as 0\n- Refused (invalid): no origin outside a Pi session" },
      { origin: { type: "string", description: "Default: the calling session" } },
      [],
      false,
      (_params, result: SessionCost) => card("action", "quiet", `${result.cost === null ? "?" : dollars(result.cost)} spent by the factory`, result.cost === null ? {} : { cost: Math.round(result.cost * 100) }),
    ),
    "waves.list": spec(
      { summary: "List waves with their orchestrators, plans' agents, factory tree and agents table", help: "- Default: the open waves and those ended within 24 hours; `all: true` the whole history\n- Filters repo, tag, origin, open combine; plan: every wave of that plan, ended or not; id: that one wave\n- With origin also the plans whose architect the session gave a turn, the session's agents outside its waves, and its brainstorm\n- With origin the tree's header and the agents foot cover the session's whole history whatever the window: its ended waves outside the listing by their kept record, the plans of every one of its waves' stores, its tasks outside waves; the agents rows keep the window. id, plan, tag, repo narrow them\n- Header: cost the session's cost (the rule of sessions.cost; ended waves outside the listing by their kept record); over the done tasks of the last ≤10 ended plans (averagedPlans): costPerTask, timePerTask the means of their own cost and time; allInCostPerTask the plans' whole cost over them; planTimePerTask the throughput, plan durations over them\n- Costs in dollars and times in ms, unrounded; null when unknown, and tree.unknown names each agent `{kind, id, why}` whose usage is unknown and each ended wave whose kept record could not be computed\n- Tree groups: now (work at it or waiting for a ruling), plans (brainstorm, open plans by plan name, open waves without a plan), history (ended plans, waves and tasks)\n- Answers `{waves, orchestrators, plans, tree: {header: {active, cost, costPerTask, timePerTask, allInCostPerTask, planTimePerTask, averagedPlans}, now, plans, history, unknown}, agents: {rows, foot}, brainstorm: {repo, store, logs, graph: {nodes, roots}} | null}`; brainstorm is null without origin or for an ordinary session\n- Refused (invalid): an empty origin or an invalid tag; (not_found) an unknown id" },
      {
        repo: { type: "string", description: "Only this repository's waves" },
        tag: { type: "string", description: "Only the waves under this tag" },
        origin: { type: "string", description: "Only the waves this session declared" },
        open: { type: "boolean", description: "true: only the waves not merged or cancelled" },
        id: { type: "string", description: "Only this wave: its id or a unique prefix" },
        plan: { type: "string", description: "Only this plan store's waves, ended or not" },
        all: { type: "boolean", description: "true: also the waves ended more than 24 hours ago" },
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
      { summary: "Run a blocked or interrupted wave again, a plan's wave after merging the plan's target into its central branch", help: "- A plan's wave: the plan's target is brought into its central branch first (fast-forward or one merge commit); a conflict blocks the wave (conflict) until merged by hand in the plan's worktree, and nothing more of the retry runs\n- Blocked with tasks not started or not finished: builds again; blocked otherwise: review and merge again from the rebase; blocked before its start: queued again; an orchestrator that ended without orchestration: its turn runs again\n- Blocked by a failed or interrupted gate proof: its branch moves to the target's tip, that tip is proven again, then it builds\n- Interrupted: resumes from its log\n- Also retries each interrupted task of the wave and merges again each task waiting on a red base; a task's refusal keeps no other from its retry\n- Answers `{wave, commit, retried: task ids, refused: {id, why}[]}`; commit: the tip of the wave's target it works from\n- Refused: the wave is neither blocked nor interrupted" },
      { id: WAVE_ID },
      ["id"],
      true,
      (_params, result: { wave: WaveView; commit: string; retried?: string[]; refused?: { id: string; why: string }[] }) => {
        const lines = [`- from ${result.wave.target} at ${short(result.commit)}`, ...(result.retried ?? []).map((id) => `- retried task ${short(id)}`), ...(result.refused ?? []).map((task) => `- refused task ${short(task.id)}: ${task.why}`)];
        return decision(waveCard(result.wave, ""), `retried wave ${result.wave.tag}`, lines.join("\n"));
      },
      (params) => waveCause(params.id),
    ),
    "waves.cancel": spec(
      { summary: "Stop a wave and cancel its unfinished tasks", help: "- Stops its runner; its branch stays\n- Waves after it that have not started can never start; started ones stacked on it are told\n- Answers `{wave}`\n- Refused: the wave is merged or cancelled already\n- Failed: cancelled, but cleaning up its tasks or branch failed; the error names what to do by hand" },
      { id: WAVE_ID },
      ["id"],
      true,
      (_params, result: { wave: WaveView }) => decision(waveCard(result.wave, ""), `cancelled wave ${result.wave.tag}`),
      (params) => waveCause(params.id),
    ),
    "waves.remove": spec(
      { summary: "Delete a wave's record and its tasks", help: "- Tasks are removed as tasks.remove does; one with uncommitted work only with force\n- Its branch is deleted only when the wave is merged, or never started and empty, and no open wave holds it\n- Answers `{removed: id}`\n- Refused: the wave has a runner; one of its tasks is not removable; a wave comes after it (cancel or remove that first)" },
      { id: WAVE_ID, force: { type: "boolean", description: "Also drop its tasks' commits their target lacks and uncommitted changes" } },
      ["id"],
      true,
      (_params, result: { removed: string }) => card("action", "quiet", `removed wave ${short(result.removed)}`, { id: short(result.removed) }),
    ),
  },
  get handlers(): Handlers {
    return { ...WAVE_START_HANDLERS, ...WAVE_HANDLERS, ...WAVE_VIEW_HANDLERS };
  },
  toolBlurb: "A wave's after names waves it waits for; a task's after names keys of its wave.",
});
