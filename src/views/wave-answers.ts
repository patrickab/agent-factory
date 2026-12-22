/**
 * The answers of `waves.get` (`waveDetail`) and `waves.list` (`listWaveAnswer`): wave looks (`wave-views.ts`) joined
 * with their plans' feedback, the orchestrators' views, the tree and agents table (`treeInput`, `view-rows.ts`) and
 * the session's brainstorm (`brainstormAnswer`); its workspaces are the tree input's, so answer and tree agree.
 * - A listing reads the task records once for all its waves (`ListingReads`); a wave removed meanwhile is left out
 */
import { ANSWER_VERSIONS, type OrchestratorView, type WavesListAnswer, type WaveView } from "../answers.ts";
import { waveFeedback } from "../plan/feedback.ts";
import { taskMarkdown } from "../task/task-shape.ts";
import { tasksById } from "../task/tasks.ts";
import { FactoryError } from "../base/util.ts";
import { waveFinal } from "../wave/wave-record.ts";
import { findWave, listWaves, readWave } from "../wave/wave-store.ts";
import { lookWave, sessionPart, type ListingReads, type WaveLook } from "../wave/wave-views.ts";
import { isWavesAddCall, turnsTime, type WaveOrchestrator } from "../wave/orchestrator-session.ts";
import { agentTable, factoryTree, LISTED_WINDOW } from "./view-rows.ts";
import { treeInput } from "./tree-input.ts";
import { brainstormAnswer } from "./brainstorm-answer.ts";

/** `waves.get`'s answer: the wave's view with its contracts, feedback, task reviews and each task's request and files, its agents and what their numbers could not know. */
export async function waveDetail(id: string) {
  const file = await findWave(id);
  const { view, agents, unknown } = await lookWave(file.declaration.id);
  const { fold } = await readWave(view.id);
  const tasks = view.tasks.map((task) => {
    const folded = fold.tasks.find((candidate) => candidate.key === task.key)!;
    const { files } = folded;
    return { ...task, request: taskMarkdown(folded), ...(files === undefined ? {} : { files }) };
  });
  return { wave: { ...view, tasks, taskReviews: fold.taskReviews, contracts: fold.contracts ?? [], feedback: await waveFeedback(file.declaration.plan, view.id) }, agents, unknown };
}

/** What `waves.list` narrows its listing by; `repo` a primary checkout. */
export interface WaveListing {
  repo?: string;
  tag?: string;
  origin?: string;
  open?: boolean;
  id?: string;
  plan?: string;
  all?: boolean;
}

/** `waves.list`'s answer. */
export async function listWaveAnswer(listing: WaveListing): Promise<WavesListAnswer> {
  const { repo, tag, origin, plan } = listing;
  const openScope = listing.open === true ? "open" : "recent";
  const scope = listing.all === true ? "all" : openScope;
  const chosen = listing.id === undefined ? await listWaves({ repo, tag, plan, scope }) : [await findWave(listing.id)];
  const files = chosen.filter((file) => (origin === undefined || file.declaration.origin === origin) && (listing.open !== true || !waveFinal(file.fold.stage)));
  // Every open wave, for the waves after each listed one (`removalBlockers`, `afterLook`): a targeted or tag-narrowed answer misses them.
  const isNarrowed = listing.id !== undefined || plan !== undefined || tag !== undefined;
  const all = isNarrowed ? await listWaves() : chosen;
  // One read of the task records for every wave, not one per wave and task.
  const read: ListingReads = { records: await tasksById() };
  // A wave removed since the listing is left out.
  const looks = await Promise.all(files.map((file) => lookWave(file.declaration.id, all, read).catch((error: unknown) => (error instanceof FactoryError && error.code === "not_found" ? null : Promise.reject(error)))));
  const found = looks.filter((look) => look !== null);
  // A session's tree holds every wave it ever declared: those outside the listing from their folds.
  const isSessionTotal = origin !== undefined && listing.id === undefined && plan === undefined;
  const ended = isSessionTotal ? { shownIds: new Set(files.map((file) => file.declaration.id)), filter: { repo, tag } } : undefined;
  const input = await treeInput(found, { origin, repo, ended, window: listing.all === true ? { kind: "all" } : LISTED_WINDOW });
  const now = new Date().toISOString();
  return { version: ANSWER_VERSIONS["waves.list"], waves: found.map((look) => look.view), orchestrators: orchestratorViews(found), plans: [...input.plans], tree: factoryTree(input, now), agents: agentTable(input, now), brainstorm: input.brainstorm === null ? null : await brainstormAnswer(input.brainstorm), workspaces: [...input.workspaces] };
}

/** The orchestrators of the waves `looks`, those before their first turn or without a plan left out. */
function orchestratorViews(looks: readonly WaveLook[]): OrchestratorView[] {
  return looks.flatMap(({ view, orchestrator }) => (orchestrator === null || view.plan === null ? [] : [orchestratorView(view, view.plan, orchestrator)]));
}

function orchestratorView({ id, tag }: WaveView, plan: string, { turns, summary, subject, questions, agent }: WaveOrchestrator): OrchestratorView {
  const { usage } = sessionPart(summary);
  const { context } = summary;
  const calls = turns.flatMap((turn) => turn.calls);
  return {
    wave: id,
    tag,
    plan,
    agent,
    usage,
    context,
    time: turnsTime(turns),
    doing: subject !== null && typeof subject === "object" ? { task: subject.task } : subject,
    contracts: calls.filter((call) => call.name === "contract_write").map((call) => ({ name: String(call.arguments.name), op: call.arguments.op })),
    tasks: calls.filter(isWavesAddCall).flatMap((call) => (call.arguments.tasks as Record<string, unknown>[]).map((task) => ({ key: String(task.key), title: String(task.title) }))),
    questions,
  };
}
