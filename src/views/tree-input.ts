/**
 * The factory tree's input (`treeInput`, contract wave-metrics-specification-40/assembly): the one assembly of
 * `waves.list` and the Pi widget over a listing's wave looks, with the session's agents outside waves, its brainstorm,
 * its ended waves as kept folds, the plans with their map reports and identities. `noticeInputs`: what the notifier
 * judges for a session, its tree's input included.
 * - A final wave without a kept record is computed from its session files (`keptOf`); one that cannot be is `unknown`
 * - Rows come from `wave-views.ts`'s builders (`coderRow`, `scoutAgentRow`, `agentRow`) only
 */
import type { AgentRow, PlanView, Unknown, WaveDeclaration } from "../answers.ts";
import { basename } from "node:path";
import { findBrainstorm, sessionBrainstormLook } from "../plan/brainstorm.ts";
import { planNameOf, planNamesByStore } from "../plan/plan-store.ts";
import { readPlanState } from "../plan/plan-state.ts";
import { planView, sessionPlanViews } from "../plan/plan-views.ts";
import { LISTED_WINDOW, type PlanIdentity, type TreeInput } from "./view-rows.ts";
import { readMapReport, type MapReport } from "../agents/map-use.ts";
import { readScouts, taskLook, type ReviewTotal, type TaskView } from "../task/task-views.ts";
import { isFinal } from "../task/state.ts";
import { listTasks, tagInGroup, type TaskRecord } from "../task/tasks.ts";
import { errorText, oneLine } from "../base/util.ts";
import { waveFinal, type EndedFold, type WaveFile, type WaveFold } from "../wave/wave-record.ts";
import { listWaves, readWaveFolds } from "../wave/wave-store.ts";
import { agentRow, byStarted, coderRow, lookWave, scoutAgentRow, taskView, taskWave, type RunPlace, type WaveLook } from "../wave/wave-views.ts";
import { keptOf } from "../wave/wave-kept.ts";

/**
 * The agents of the Pi session `origin` that belong to no wave, by `started`: per task it started outside a wave the
 * coder, the reviewer (once it reviewed) and the task's scouts; the scouts the session sent itself.
 */
export async function sessionAgents(origin: string): Promise<AgentRow[]> {
  const records = (await listTasks()).filter((record) => record.origin === origin && record.wave === null);
  const tasks = await Promise.all(records.map(taskAgents));
  const ownPlace: RunPlace = { origin, plan: null, wave: null, task: null };
  const ownScouts = (await readScouts({ kind: "session", id: origin })).map((scout) => scoutAgentRow(scout, ownPlace, null));
  return byStarted([...tasks.flat(), ...ownScouts]);
}

/** The agents of a task outside a wave: its coder, its reviewer once it reviewed, its scouts. */
export async function taskAgents(record: TaskRecord): Promise<AgentRow[]> {
  const look = await taskLook(record, await taskWave(record));
  const place: RunPlace = { origin: record.origin, plan: null, wave: null, task: record.id };
  const rows = [coderRow(record.tag, look, place, null)];
  if (look.reviews !== null) rows.push(taskReviewerRow(look.view, look.reviews));
  return [...rows, ...look.scouts.map((scout) => scoutAgentRow(scout, place, null))];
}

/** The reviewer of a task outside a wave: each review a session of its own, one row for all of them. */
function taskReviewerRow(task: TaskView, reviews: ReviewTotal): AgentRow {
  const isReviewing = task.state === "reviewing";
  const status = isReviewing ? "reviewing" : task.state !== null && isFinal(task.state) ? "done" : "idle";
  // `task` null: its review records count in the task's cost already (`taskUsage`).
  const caller = { origin: task.origin, plan: null, wave: null, task: null, started: new Date(reviews.began).toISOString(), time: reviews.wallMs, agent: task.agents?.reviewer ?? null, tag: null, status, active: isReviewing && task.running, name: "reviewer", description: task.title };
  return agentRow(`reviewer:${task.id}`, caller, { usage: reviews.usage, context: null, firstTurn: null });
}

/**
 * The tree's input over a listing's wave `looks`. With `origin` its agents outside waves and its brainstorm join; with
 * `ended` too, its final waves outside `ended.shownIds` narrowed by `ended.filter` join as their kept folds
 * (`sessionEndedFolds`). `settled`: the waves the caller adds from looks of its own (the notifier's final, delivered
 * ones): their plans join.
 */
export async function treeInput(
  looks: WaveLook[],
  { origin, ended: endedScope, window, settled = [] }: { origin?: string; ended?: { shownIds: ReadonlySet<string>; filter: { repo?: string; tag?: string } }; window: TreeInput["window"]; settled?: readonly { plan: string | null }[] },
): Promise<TreeInput> {
  const listed = looks.map((look) => look.view);
  const others = origin === undefined ? [] : await sessionAgents(origin);
  const brainstorm = origin === undefined ? null : await sessionBrainstormLook(origin);
  const { ended, unknown } = origin !== undefined && endedScope !== undefined ? await sessionEndedFolds(origin, endedScope.shownIds, endedScope.filter) : { ended: [], unknown: [] };
  const plans = await treePlanViews(origin, [...listed, ...settled, ...ended]);
  const planned = [...listed, ...settled, ...ended, ...plans.map((view) => ({ plan: view.plan }))];
  const maps = await mapReports(planned);
  const identities = await planIdentities(planned.flatMap((item) => (item.plan === null ? [] : [item.plan])));
  return { waves: looks, ended, unknown, plans, maps, planIdentities: identities, others, brainstorm, window };
}

/** Whether the wave reports to the session `origin` of the repository `repo`: its own, or a plan's declared without origin in `repo` (contract supervisor-notice-routing). */
function reportsTo(declaration: WaveDeclaration, origin: string, repo: string | null): boolean {
  if (declaration.origin === origin) return true;
  return declaration.origin === null && declaration.plan !== null && declaration.repo === repo;
}

/**
 * What notifications (`notify.ts`) judge for the Pi session `origin` of the repository `repo` (null: none), and its
 * tree's input as `waves.list {origin}` builds it (`treeInput`). Its own work is what it started and declared, and the
 * origin-less plan waves of `repo` with their tasks (`reportsTo`). Only those records are read; the ids in `skip` not
 * even those (the notifier's finished, delivered ones).
 * - `tasks`, `waves`: the views of its tasks and the looks of its waves in `listWaves()`'s default scope, a wave with
 *   whether it builds stuck and its log
 * - `tree`: those looks; a final wave out of the scope comes as its kept fold. `settled`: the waves in `skip.waves` still
 *   in the scope, whose looks the caller keeps and adds to the tree
 * - `peers`: the other sessions' work on the repositories of its own, the tasks in `skip.peers` (final when read before) left out
 */
export async function noticeInputs(
  origin: string,
  skip: { tasks?: ReadonlySet<string>; waves?: ReadonlySet<string>; peers?: ReadonlySet<string> } = {},
  repo: string | null = null,
): Promise<{ tasks: TaskView[]; waves: WaveLook[]; tree: TreeInput; settled: string[]; peers: { tasks: TaskView[]; waves: WaveFile[] } }> {
  const allRecords = await listTasks();
  const all = await listWaves();
  const ownFiles = all.filter((file) => reportsTo(file.declaration, origin, repo)).map((file) => file.declaration);
  const ownWaveIds = new Set(ownFiles.map((declaration) => declaration.id));
  const isOwnRecord = (record: TaskRecord) => record.origin === origin || (record.origin === null && record.wave !== null && ownWaveIds.has(record.wave));
  const repos = new Set([...allRecords.filter((record) => record.origin === origin).map((record) => record.repo), ...all.filter((file) => file.declaration.origin === origin).map((file) => file.declaration.repo)]);
  const records = allRecords.filter((record) => isOwnRecord(record) && !skip.tasks?.has(record.id));
  const files = all.filter((file) => ownWaveIds.has(file.declaration.id));
  const peerRecords = allRecords.filter((record) => !isOwnRecord(record) && repos.has(record.repo) && !skip.peers?.has(record.id));
  const tasks = await Promise.all(records.map((record) => taskView(record)));
  const isSettled = (file: WaveFile) => skip.waves?.has(file.declaration.id) === true;
  const waves = await Promise.all(files.filter((file) => !isSettled(file)).map((file) => lookWave(file.declaration.id, all)));
  const peers = { tasks: await Promise.all(peerRecords.map((record) => taskView(record))), waves: all.filter((file) => !ownWaveIds.has(file.declaration.id) && repos.has(file.declaration.repo)) };
  const settled = files.filter(isSettled).map((file) => file.declaration);
  const shownIds = new Set(files.map((file) => file.declaration.id));
  const tree = await treeInput(waves, { origin, ended: { shownIds, filter: {} }, window: LISTED_WINDOW, settled });
  return { tasks, waves, tree, settled: settled.map((declaration) => declaration.id), peers };
}

/**
 * The folds of the final waves the Pi session `origin` declared, narrowed by `filter`, but those in `shownIds`, each
 * with its kept record: one without is computed from its session files (`keptOf`), and when that fails it is in `unknown`.
 */
async function sessionEndedFolds(origin: string, shownIds: ReadonlySet<string>, filter: { repo?: string; tag?: string }): Promise<{ ended: EndedFold[]; unknown: Unknown[] }> {
  const isChosen = (fold: WaveFold) =>
    waveFinal(fold.stage) &&
    fold.origin === origin &&
    !shownIds.has(fold.id) &&
    (filter.repo === undefined || fold.repo === filter.repo) &&
    (filter.tag === undefined || tagInGroup(fold.tag, filter.tag));
  const ended: EndedFold[] = [];
  const unknown: Unknown[] = [];
  for (const fold of (await readWaveFolds()).filter(isChosen)) {
    try {
      ended.push({ ...fold, kept: fold.kept ?? keptOf(await lookWave(fold.id)) });
    } catch (error) {
      unknown.push({ kind: "wave", id: fold.id, why: `its kept record could not be computed: ${oneLine(errorText(error))}` });
    }
  }
  return { ended, unknown };
}

/** The tree's plans: the view of every plan store of `waves`, and with `origin` the plans whose architect it gave a turn. */
async function treePlanViews(origin: string | undefined, waves: readonly { plan: string | null }[]): Promise<PlanView[]> {
  const sessionPlans = origin === undefined ? [] : await sessionPlanViews(origin);
  const sessionStores = new Set(sessionPlans.map((view) => view.plan));
  const waveStores = new Set(waves.flatMap((wave) => (wave.plan === null ? [] : [wave.plan])));
  const wavePlanViews = await Promise.all([...waveStores].filter((store) => !sessionStores.has(store)).map(planView));
  return [...wavePlanViews.filter((view) => view !== null), ...sessionPlans];
}

/** The map reports of the plan stores `of` names, by store; a store without one is left out. */
async function mapReports(of: readonly { plan: string | null }[]): Promise<Record<string, MapReport>> {
  const stores = [...new Set(of.flatMap((item) => (item.plan === null ? [] : [item.plan])))];
  const reports = await Promise.all(stores.map(async (store) => [store, await readMapReport(store)] as const));
  return Object.fromEntries(reports.flatMap(([store, report]) => (report === null ? [] : [[store, report]])));
}

/** The plan identity of each of `stores` (contract waves-list-answer, tree), claimed in the brainstorm of its `PlanState.brainstormRepo`. */
async function planIdentities(stores: readonly string[]): Promise<Record<string, PlanIdentity>> {
  const claimsOf = new Map<string, Promise<Map<string, string>>>();
  const claims = async (brainstormRepo: string) => {
    const brainstorm = findBrainstorm(brainstormRepo);
    return brainstorm === null ? new Map<string, string>() : planNamesByStore(await brainstorm.logs.plan.state());
  };
  const identityOf = async (store: string): Promise<PlanIdentity> => {
    const brainstormRepo = (await readPlanState(store))?.brainstormRepo;
    if (brainstormRepo !== undefined && !claimsOf.has(brainstormRepo)) claimsOf.set(brainstormRepo, claims(brainstormRepo));
    const planName = brainstormRepo === undefined ? undefined : (await claimsOf.get(brainstormRepo)!).get(store);
    // A store no plan record claims is a plan of its own.
    return planName === undefined ? { key: store, name: planNameOf(store) } : { key: `${basename(brainstormRepo!)}/${planName}`, name: planName };
  };
  const unique = [...new Set(stores)];
  return Object.fromEntries(await Promise.all(unique.map(async (store) => [store, await identityOf(store)] as const)));
}
