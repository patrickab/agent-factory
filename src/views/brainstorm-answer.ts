/**
 * The brainstorm answer of `waves.list` and `brainstorm.get` (`brainstormAnswer`): its logs and the relation graph
 * (`plan/brainstorm-graph.ts`) over its plans' waves, tasks and agents.
 * - Every wave of every plan store a plan record claims (`planNamesByStore`), whatever its age or stage
 * - A standalone task joins when it comes from a brainstorm record (`from`)
 * - A plan reads cancelled when every store has waves, all of them cancelled, and none landed
 * - Timeline facts come from records already kept: a wave's span from its look (`began`, `ended`), a task's from its
 *   view (`taskSpan`), an agent's last fact from the looks' `lastFacts`, a merged task's commit title from git
 */
import { ANSWER_VERSIONS, type BrainstormAnswer, type BrainstormLook } from "../answers.ts";
import { commitTitleIfPresent } from "../base/git.ts";
import { runCommand } from "../base/run.ts";
import { brainstormGraph, type GraphAgentInput, type GraphPlanInput, type GraphTaskInput, type GraphWaveInput, type PlanStatus } from "../plan/brainstorm-graph.ts";
import { isPlanLanded, planNamesByStore } from "../plan/plan-store.ts";
import type { WaveFile } from "../wave/wave-record.ts";
import { servedSpecifications } from "./plan-answer.ts";
import { planLook } from "../plan/plan-views.ts";
import { taskLastFacts, taskLook, taskSpan, type TaskView } from "../task/task-views.ts";
import { tasksById } from "../task/tasks.ts";
import { listWaves } from "../wave/wave-store.ts";
import { lookWave, taskWave, type ListingReads } from "../wave/wave-views.ts";
import { taskAgents } from "./tree-input.ts";

/** The plan stores of each brainstorm plan name (`planNamesByStore`); a name without a store has none. */
function factoryStoresByPlanName(look: BrainstormLook, planNames: string[]): Map<string, string[]> {
  const stores = new Map(planNames.map((planName) => [planName, [] as string[]]));
  for (const [store, planName] of planNamesByStore(look.logs.plan.items)) stores.get(planName)?.push(store);
  return stores;
}

async function planStatusOf(stores: readonly string[], wavesOfStore: Map<string, WaveFile[]>): Promise<PlanStatus> {
  if (stores.length === 0) return "planned";
  const isStoreLanded = await Promise.all(stores.map(isPlanLanded));
  if (isStoreLanded.every(Boolean)) return "landed";
  const isStoreAbandoned = (store: string, index: number) => {
    const waves = wavesOfStore.get(store)!;
    return !isStoreLanded[index] && waves.length > 0 && waves.every((wave) => wave.fold.stage === "cancelled");
  };
  return stores.every(isStoreAbandoned) ? "cancelled" : "building";
}

/** The graph's input of a started task: its span, and its commit once its change merged (and is still in its repository). */
async function startedTaskInput(view: TaskView): Promise<GraphTaskInput> {
  const task = { id: view.id, title: view.title, state: view.state ?? ("pending" as const), span: taskSpan(view) };
  const commit = view.merged === null ? null : await commitTitleIfPresent(runCommand, view.repo, view.merged);
  return commit === null ? task : { ...task, commit };
}

export async function brainstormAnswer(look: BrainstormLook): Promise<BrainstormAnswer> {
  const planItems = [...look.logs.plan.items, ...look.logs.specification.items];
  const planNames = [...new Set(planItems.map((item) => String(item.plan_name)))];
  const storesOf = factoryStoresByPlanName(look, planNames);
  const specificationsOf = (planName: string) => look.logs.specification.items.filter((item) => item.plan_name === planName);
  // Every wave of every store, whatever its age or stage; looked at in parallel over one read of the task records.
  const allStores = [...storesOf.values()].flat();
  const wavesOfStore = new Map(await Promise.all(allStores.map(async (store) => [store, await listWaves({ plan: store })] as const)));
  const planWaveFiles = [...storesOf].flatMap(([planName, stores]) => stores.flatMap((store) => wavesOfStore.get(store)!.map((file) => ({ planName, file }))));
  const waveFiles = planWaveFiles.sort((a, b) => a.file.declaration.createdAt.localeCompare(b.file.declaration.createdAt));
  const openWaves = await listWaves();
  const records = await tasksById();
  const read: ListingReads = { records };
  const waveLooks = await Promise.all(waveFiles.map(async ({ planName, file }) => {
    const { view, agents: waveRuns, taskLooks, lastFacts, began, ended } = await lookWave(file.declaration.id, openWaves, read);
    // A run of the wave hangs under its task, else under the wave.
    const waveAgents: GraphAgentInput[] = waveRuns.map((run) => ({ run, lastFact: lastFacts.get(run.id) ?? null, parentId: run.task ?? view.id }));
    const tasks = await Promise.all(view.tasks.map(async (task) => {
      const look = taskLooks.get(task.key);
      // Not started, or started with its record gone: no launch is known.
      return look === undefined ? { id: task.id, title: task.title, state: task.state, span: null } : startedTaskInput(look.view);
    }));
    const specifications = servedSpecifications(file.declaration.specifications, specificationsOf(planName));
    const span = began === null ? null : { start: began, end: ended };
    const wave: GraphWaveInput = { id: view.id, tag: view.tag, title: view.title, planName, stage: view.stage, specifications, span, tasks };
    return { wave, agents: waveAgents };
  }));
  const waves = waveLooks.map(({ wave }) => wave);
  const agents = waveLooks.flatMap((waveLook) => waveLook.agents);
  const plans: GraphPlanInput[] = await Promise.all([...storesOf].map(async ([planName, stores]) => ({ planName, status: await planStatusOf(stores, wavesOfStore) })));
  const standalone = [...records.values()].filter((record) => record.repo === look.repo && record.wave === null && (record.from?.length ?? 0) > 0);
  const standaloneLooks = await Promise.all(standalone.map(async (record) => ({ record, look: await taskLook(record, await taskWave(record)) })));
  const tasks = await Promise.all(standaloneLooks.map(async ({ record, look }) => ({ ...(await startedTaskInput(look.view)), from: record.from ?? [] })));
  // A task's reviewer outside a wave belongs to no task by its run (contract metrics): its record names the parent.
  for (const { record, look } of standaloneLooks) {
    const lastFacts = taskLastFacts(look);
    for (const run of await taskAgents(record)) agents.push({ run, lastFact: lastFacts.get(run.id) ?? null, parentId: record.id });
  }
  for (const [planName, stores] of storesOf) {
    for (const store of stores) {
      const plan = await planLook(store);
      if (plan === null) continue;
      for (const run of plan.view.agents) agents.push({ run, lastFact: plan.lastFacts.get(run.id) ?? null, planName });
    }
  }
  return { ...look, version: ANSWER_VERSIONS["brainstorm.get"], graph: brainstormGraph({ logs: look.logs, plans, waves, tasks, agents }) };
}
