/**
 * The views' access to the repository's brainstorm (`brainstorm.ts`) as the human role `user`, and the approval that
 * starts a plan.
 * - `brainstorm.get` reads every log and their relation graph, `brainstorm.call` runs one of the user's generated tools
 *   through `Log.perform`; after a write of a plan or specification it runs `startApprovedPlan`
 * - `startApprovedPlan`: an approved plan gets one plan store per repository of its specifications and one wave per
 *   specification once the specifications it builds on have theirs; a wave whose specification changed takes its new
 *   goal and title while its stage still takes a goal; idempotent, so every write may call it
 * - A newly declared wave gets one quiet plan note naming the specifications of its plan and repository that have a
 *   wave yet no builds-on path to or from its own: each such pair is named once, when the later one gets its wave
 * - `requireSpecificationEditable`: an edit of a specification whose wave reviews, merges or merged is refused
 * - `brainstorm.get` and `brainstorm.call` have no view: an agent is never offered them, since they write under the user's name
 * - `brainstorm.open` marks the calling session as a factory session of the repository's brainstorm (creating the store);
 *   it has a view, so the supervisor's `factory` tool offers it
 */
import { basename, join } from "node:path";
import { architectContracts, architectPending, startArchitect, type SpecificationContracts } from "./architect.ts";
import { card, lineNotice, notice } from "./cards.ts";
import { brainstormAnswer } from "./wave-views.ts";
import { BRAINSTORM_RECORDS, findBrainstorm, lookBrainstorm, markBrainstormSession, openBrainstorm, type Brainstorm, type BrainstormRecordName } from "./brainstorm.ts";
import { recordGraph, type GraphNode } from "./brainstorm-graph.ts";
import { isConventionalTitle } from "./commitmsg.ts";
import { primaryOf, type Params } from "./core-shared.ts";
import { feature, REPO, spec } from "./feature.ts";
import { PLAN_HANDLERS } from "./core-plan.ts";
import { createPlanStore, isPlanLanded, planSpecificationOf, specificationMarkdown, specificationRepo, type PlanSpecification } from "./feature-plans.ts";
import type { RunnerEnv } from "./launch.ts";
import { withLock } from "./lock.ts";
import type { Notice } from "./notify.ts";
import type { PlanView } from "./plan-views.ts";
import { factoryHome } from "./settings.ts";
import { ls } from "./store.ts";
import { WAVE_START_HANDLERS } from "./wave-start.ts";
import { listWaves, waveClosed, waveFinal, type WaveFold, type WaveStage } from "./waves.ts";
import type { Handlers } from "./feature.ts";
import type { Item } from "memory-store";
import { FactoryError } from "./util.ts";
import { noteToSupervisor } from "./core-waves.ts";

const USER_ROLE = "user";
const RESERVED_PLAN_NAMES = ["map", "brainstorm"];

async function brainstormOf(params: Params, cwd: string | undefined): Promise<Brainstorm> {
  const repo = await primaryOf(params.repo as string, cwd);
  const brainstorm = findBrainstorm(repo);
  if (!brainstorm) throw new FactoryError("not_found", `${repo} has no brainstorm store`);
  return brainstorm;
}

/** One specification as approval sees it, with the ids of the plan's specifications it builds on. */
type ApprovedSpecification = PlanSpecification & { buildsOn: string[] };
type ApprovedPlan = { plan: Item; specifications: ApprovedSpecification[]; openQuestions: GraphNode[]; missingLinks: string[] };

/**
 * The approved plan record `planName` and its specifications, highest priority first; null when it is not approved.
 * `openQuestions`: open questions under the specifications' ideas; `missingLinks`: their links to no live record.
 */
async function approvedSpecifications(brainstorm: Brainstorm, planName: string): Promise<ApprovedPlan | null> {
  const { logs } = await lookBrainstorm(brainstorm);
  const plan = logs.plan.items.find((item) => item.plan_name === planName && item.approved === "yes");
  if (plan === undefined) return null;
  const items = logs.specification.items.filter((item) => item.plan_name === planName);
  const graph = recordGraph(logs);
  const specificationIds = new Set(items.map((item) => item.id));
  const ideaIds = new Set(items.flatMap((item) => (item.from as string[]).filter((id) => id.startsWith("idea-"))));
  const isOpenQuestionOnIdeas = (node: GraphNode) => node.kind === "question" && node.status === "open" && node.from.some((id) => ideaIds.has(id));
  const openQuestions = graph.nodes.filter(isOpenQuestionOnIdeas);
  const missingLinks = graph.nodes.filter((node) => specificationIds.has(node.id)).flatMap((node) => node.missing);
  const specifications = await Promise.all(
    items.map(async (item) => {
      const specification = await planSpecificationOf(brainstorm, item);
      return { ...specification, buildsOn: specification.from.filter((id) => specificationIds.has(id)) };
    }),
  );
  return { plan, specifications, openQuestions, missingLinks };
}

/** The first cycle among the specifications' builds-on links, as ids; null when there is none. */
function buildsOnCycle(specifications: ApprovedSpecification[]): string[] | null {
  const byId = new Map(specifications.map((specification) => [specification.id, specification]));
  const done = new Set<string>();
  const visit = (id: string, path: string[]): string[] | null => {
    if (path.includes(id)) return [...path.slice(path.indexOf(id)), id];
    if (done.has(id)) return null;
    for (const next of byId.get(id)?.buildsOn ?? []) {
      const cycle = visit(next, [...path, id]);
      if (cycle !== null) return cycle;
    }
    done.add(id);
    return null;
  };
  for (const id of byId.keys()) {
    const cycle = visit(id, []);
    if (cycle !== null) return cycle;
  }
  return null;
}

const storeOf = (repo: string, planName: string) => `${basename(repo)}/${planName}`;

/** Whether a wave in `stage` takes a new goal: the rule `waves.update` refuses a goal by. */
const takesGoal = (stage: WaveStage) => !waveFinal(stage) && !waveClosed(stage) && stage !== "reviewing";

/** Throws unless the approved plan may start: every refusal is checked before anything is created. */
async function requireStartable(planName: string, approved: ApprovedPlan): Promise<void> {
  const refused = (message: string) => new FactoryError("refused", `the plan ${planName} ${message}`);
  if (RESERVED_PLAN_NAMES.includes(planName)) throw new FactoryError("invalid", `the plan name ${planName} is reserved; choose another`);
  const { specifications, openQuestions, missingLinks } = approved;
  if (specifications.length === 0) throw refused("has no specification");
  if (openQuestions.length > 0) throw refused(`has open questions: ${openQuestions.map((question) => `${question.id} (${question.title})`).join(", ")}`);
  if (missingLinks.length > 0) throw refused(`has specifications linking to ${missingLinks.join(", ")}, which name no live brainstorm record`);
  const unconventional = specifications.filter((specification) => !isConventionalTitle(specification.title));
  if (unconventional.length > 0) {
    const named = unconventional.map((specification) => `${specification.id} (${JSON.stringify(specification.title)})`).join(", ");
    throw new FactoryError("invalid", `the plan ${planName}: the titles of ${named} are no conventional commit titles like "feat: text"`);
  }
  const cycle = buildsOnCycle(specifications);
  if (cycle !== null) throw refused(`has specifications building on each other in a cycle: ${cycle.join(" -> ")}`);
  const factoryPlans = approved.plan.factory_plans as string[];
  for (const repo of new Set(specifications.map((specification) => specification.repo))) {
    const store = storeOf(repo, planName);
    if (!factoryPlans.includes(store) && (await ls(store)) !== null) throw refused(`needs the store ${store}, which exists and is no store of this plan`);
  }
}

/** Per repository: its plan store, created when missing and recorded in `factory_plans`. */
async function writePlanStores(brainstorm: Brainstorm, planName: string, approved: ApprovedPlan, origin: string | undefined): Promise<void> {
  let plan = approved.plan;
  for (const repo of new Set(approved.specifications.map((specification) => specification.repo))) {
    const store = storeOf(repo, planName);
    const factoryPlans = plan.factory_plans as string[];
    if (!factoryPlans.includes(store)) {
      if ((await ls(store)) === null) await createPlanStore(repo, planName, brainstorm.repo, origin);
      plan = await brainstorm.logs.plan.edit(plan.id, { factory_plans: [...factoryPlans, store] }, "factory", plan.seq, `the approval created ${store}`);
    }
  }
}

/** The waves of `store` in `repo` by the specification ids they serve, in any stage. */
async function storeWaves(repo: string, store: string): Promise<Map<string, WaveFold>> {
  const waves = new Map<string, WaveFold>();
  for (const { declaration, fold } of await listWaves({ repo, plan: store })) {
    for (const id of declaration.specifications ?? []) waves.set(id, fold);
  }
  return waves;
}

/** Each specification's wave: the wave of its store that serves it, in any stage. */
async function specificationWaves(planName: string, specifications: ApprovedSpecification[]): Promise<Map<string, WaveFold>> {
  const waves = new Map<string, WaveFold>();
  for (const repo of new Set(specifications.map((specification) => specification.repo))) {
    for (const [id, wave] of await storeWaves(repo, storeOf(repo, planName))) waves.set(id, wave);
  }
  return waves;
}

/** Throws `refused` when the specification `id` has a wave that takes no new goal any more (reviewing, merging, merged). */
export async function requireSpecificationEditable(brainstorm: Brainstorm, id: string): Promise<void> {
  const item = (await brainstorm.logs.specification.state()).find((candidate) => candidate.id === id);
  if (item === undefined) return;
  // A repository that does not resolve has no wave, and an edit must stay possible to correct it.
  const repo = await specificationRepo(brainstorm, item).catch(() => null);
  if (repo === null) return;
  const wave = (await storeWaves(repo, storeOf(repo, item.plan_name as string))).get(id);
  if (wave === undefined || wave.stage === "cancelled" || takesGoal(wave.stage)) return;
  throw new FactoryError("refused", `${id}'s wave ${wave.tag} is ${wave.stage} and takes no new goal: add a new specification for the change`);
}

/** Whether the wave of a specification another one builds on lets it start: same repository by `after`, else merged and landed. */
async function isDependencyReady(dependency: WaveFold | undefined, repo: string, planName: string): Promise<boolean> {
  if (dependency === undefined) return false;
  if (dependency.repo === repo) return dependency.stage !== "cancelled";
  return dependency.stage === "merged" && (await isPlanLanded(storeOf(dependency.repo, planName)));
}

/**
 * Each store's architect contracts, its specifications ready to declare; a store whose architect is pending is missing
 * and its architect is started (it runs the approval again after its done turn).
 */
async function architectedStores(planName: string, specifications: ApprovedSpecification[], origin: string | undefined): Promise<Map<string, SpecificationContracts[]>> {
  const contracts = new Map<string, SpecificationContracts[]>();
  for (const repo of new Set(specifications.map((specification) => specification.repo))) {
    const store = storeOf(repo, planName);
    if (await architectPending(store)) await startArchitect(store, origin ?? null);
    else contracts.set(store, await architectContracts(store));
  }
  return contracts;
}

/** The architect's provides and consumes of a specification, deduped; empty when it named none. */
function specificationContracts(architected: SpecificationContracts[], id: string): string[] {
  const entry = architected.find((candidate) => candidate.specification === id);
  return entry === undefined ? [] : [...new Set([...entry.provides, ...entry.consumes])];
}

/** Whether a builds-on path leads from the specification `fromId` to `toId`, directly or through others of the plan. */
function buildsOnPath(byId: Map<string, ApprovedSpecification>, fromId: string, toId: string): boolean {
  const visited = new Set<string>();
  const reaches = (id: string): boolean => {
    if (id === toId) return true;
    if (visited.has(id)) return false;
    visited.add(id);
    return (byId.get(id)?.buildsOn ?? []).some(reaches);
  };
  return reaches(fromId);
}

/** Tells the supervisor on the new wave `waveId` which specifications with a wave of the same repository `specification` has no builds-on path to or from. */
async function noteUnlinkedSpecifications(planName: string, specification: ApprovedSpecification, unlinked: ApprovedSpecification[], waveId: string): Promise<void> {
  const named = unlinked.map((other) => `${other.id} (${other.title})`).join(", ");
  const title = `${specification.id} of plan ${planName} has no builds-on link to ${unlinked.map((other) => other.id).join(", ")}`;
  const advice = "Their waves may change the same code side by side; a from link orders them when one builds on the other.";
  const rows = [
    { label: "plan", text: planName },
    { label: "repository", text: specification.repo },
    { label: "specification", text: `${specification.id} (${specification.title})` },
    { label: "unlinked", text: named },
  ];
  const noteCard = card("plan", "quiet", title, { rows, text: advice });
  await noteToSupervisor(waveId, `${title} in ${specification.repo}: ${named}. ${advice}`, null, "plan", noteCard);
}

/**
 * Declares the waves of the specifications that may start; answers the tags declared. A new wave gets a plan note
 * naming the specifications of its repository that have a wave, yet no builds-on path to or from its specification.
 */
async function declareReadyWaves(planName: string, specifications: ApprovedSpecification[], architected: Map<string, SpecificationContracts[]>, context: { origin?: string; env?: RunnerEnv }): Promise<string[]> {
  const waves = await specificationWaves(planName, specifications);
  const byId = new Map(specifications.map((specification) => [specification.id, specification]));
  const withWave = new Set(waves.keys());
  const declared: string[] = [];
  for (const specification of specifications) {
    if (waves.has(specification.id)) continue;
    const store = storeOf(specification.repo, planName);
    const storeContracts = architected.get(store);
    if (storeContracts === undefined) continue;
    const readiness = await Promise.all(specification.buildsOn.map((id) => isDependencyReady(waves.get(id), specification.repo, planName)));
    if (!readiness.every(Boolean)) continue;
    const after = specification.buildsOn.map((id) => waves.get(id)!).filter((wave) => wave.repo === specification.repo).map((wave) => wave.id);
    const tag = `${planName}/${specification.id}`;
    const goal = specificationMarkdown(specification);
    // DECISION GATE: Wave thinking level of an approved specification: high, since its orchestrator designs a whole specification
    const contracts = specificationContracts(storeContracts, specification.id);
    const params = { repo: specification.repo, tag, title: specification.title, plan: store, specifications: [specification.id], goal, after, thinking: "high", ...(contracts.length > 0 ? { contracts } : {}) };
    const started = (await WAVE_START_HANDLERS["waves.start"](params, { cwd: undefined, signal: undefined, env: context.env, origin: context.origin })) as { wave: { id: string } };
    declared.push(tag);
    const isUnlinked = (other: ApprovedSpecification) =>
      other.repo === specification.repo && withWave.has(other.id) && !buildsOnPath(byId, specification.id, other.id) && !buildsOnPath(byId, other.id, specification.id);
    const unlinked = specifications.filter(isUnlinked);
    if (unlinked.length > 0) await noteUnlinkedSpecifications(planName, specification, unlinked, started.wave.id);
    withWave.add(specification.id);
  }
  return declared;
}

/** Gives each specification's wave that still takes a goal its specification's goal and title; answers the tags changed. */
async function updateSpecificationGoals(specifications: ApprovedSpecification[], waves: Map<string, WaveFold>, context: { origin?: string; env?: RunnerEnv }): Promise<string[]> {
  const updated: string[] = [];
  for (const specification of specifications) {
    const wave = waves.get(specification.id);
    if (wave === undefined || !takesGoal(wave.stage)) continue;
    const goal = specificationMarkdown(specification);
    const title = specification.title;
    if (wave.goal === goal && wave.title === title) continue;
    await PLAN_HANDLERS["waves.update"]({ id: wave.id, goal, title }, { cwd: undefined, signal: undefined, env: context.env, origin: context.origin });
    updated.push(wave.tag);
  }
  return updated;
}

/**
 * Starts the approved plan `planName` of `brainstormRepo`'s brainstorm: its plan stores, the waves its specifications
 * may have now, and their changed goals on the waves they have. Idempotent; `updated`: the tags of the waves whose goal
 * changed; `waiting`: the specifications still without a wave.
 */
export async function startApprovedPlan(brainstormRepo: string, planName: string, context: { origin?: string; env?: RunnerEnv }): Promise<{ declared: string[]; updated: string[]; waiting: string[] }> {
  const lock = join(factoryHome(), "locks", `approval-${basename(brainstormRepo)}-${planName}`);
  return withLock(lock, `the plan ${planName} is being started`, Infinity, async () => {
    const brainstorm = findBrainstorm(brainstormRepo);
    const approved = brainstorm === null ? null : await approvedSpecifications(brainstorm, planName);
    if (brainstorm === null || approved === null) return { declared: [], updated: [], waiting: [] };
    await requireStartable(planName, approved);
    await writePlanStores(brainstorm, planName, approved, context.origin);
    const architected = await architectedStores(planName, approved.specifications, context.origin);
    const declared: string[] = [];
    // A wave declared in one pass lets the specifications building on it follow in the next.
    for (;;) {
      const pass = await declareReadyWaves(planName, approved.specifications, architected, context);
      if (pass.length === 0) break;
      declared.push(...pass);
    }
    const waves = await specificationWaves(planName, approved.specifications);
    const updated = await updateSpecificationGoals(approved.specifications, waves, context);
    const waiting = approved.specifications.map((specification) => specification.id).filter((id) => !waves.has(id));
    return { declared, updated, waiting };
  });
}

/** The plan name a written plan or specification item belongs to; undefined for any other record or a purge. */
export function approvalPlanName(record: string, item: Item | null): string | undefined {
  const isPlanWrite = (record === "plan" || record === "specification") && item !== null;
  return isPlanWrite ? (item.plan_name as string) : undefined;
}

const HANDLERS: Handlers = {
  "brainstorm.get": async (params, { cwd }) => {
    const look = await lookBrainstorm(await brainstormOf(params, cwd));
    return brainstormAnswer(look);
  },
  "brainstorm.call": async (params, { cwd, origin, env }) => {
    const record = params.record as BrainstormRecordName;
    const op = params.op as string;
    if (!BRAINSTORM_RECORDS.includes(record)) throw new FactoryError("invalid", `brainstorm.call: ${record} is no brainstorm record`);
    const brainstorm = await brainstormOf(params, cwd);
    const log = brainstorm.log(record);
    const userOps = log.schema(USER_ROLE).ops.filter((userOp): userOp is Exclude<typeof userOp, "list"> => userOp !== "list");
    const userOp = userOps.find((candidate) => candidate === op);
    if (!userOp) throw new FactoryError("invalid", `brainstorm.call: the user schema offers no ${op} on ${record}`);
    if (userOp !== "add" && params.id === undefined) throw new FactoryError("invalid", `brainstorm.call: ${userOp} needs an id`);
    if (userOp === "edit" && params.based_on_seq === undefined) throw new FactoryError("invalid", "brainstorm.call: edit needs based_on_seq");
    const data = { ...(params.data as Record<string, unknown> | undefined), id: params.id, based_on_seq: params.based_on_seq, reason: params.reason };
    if (record === "specification" && userOp === "edit") await requireSpecificationEditable(brainstorm, params.id as string);
    const item = await log.perform(USER_ROLE, userOp, data, USER_ROLE);
    const planName = approvalPlanName(record, item);
    if (planName === undefined) return { item, started: null };
    try {
      return { item, started: await startApprovedPlan(brainstorm.repo, planName, { origin, env }) };
    } catch (error) {
      if (!(error instanceof FactoryError)) throw error;
      throw new FactoryError(error.code, `brainstorm.call: ${item!.id} was written, but the plan ${planName} did not start: ${error.message}`);
    }
  },
  "brainstorm.open": async (params, { cwd, origin }) => {
    if (!origin) throw new FactoryError("invalid", "brainstorm.open needs the calling session");
    const repo = await primaryOf(params.repo as string, cwd);
    const { logs } = await lookBrainstorm(await openBrainstorm(repo));
    const mark = await markBrainstormSession(origin, repo);
    const seqs = Object.fromEntries(BRAINSTORM_RECORDS.map((name) => [name, logs[name].seq]));
    return { ...mark, seqs };
  },
};

/** The notice of a plan's ended latest architect turn, to the session it ran for; none while it runs. */
function architectNotice(view: PlanView): Notice[] {
  const turn = view.architect?.turns.at(-1);
  if (turn === undefined || turn.origin === null || turn.state === "running") return [];
  const key = `architect:${view.plan}:${turn.id}`;
  if (turn.state === "done") {
    const title = `the architect of ${view.plan} wrote the contracts`;
    const rows = turn.specifications.map(({ specification, provides, consumes }) => ({ label: specification, text: `provides ${provides.join(", ") || "none"} · consumes ${consumes.join(", ") || "none"}` }));
    return [lineNotice(key, turn.origin, title, () => card("action", "quiet", title, rows.length > 0 ? { rows } : {}))];
  }
  const title = `the architect of ${view.plan} ${turn.state}`;
  const next = { label: "next", text: "write the plan record or one of its specifications (brainstorm) to retry" };
  const error = turn.error ?? "the runner ended during the turn";
  return [{ ...notice(key, turn.origin, title, () => card("action", "attention", title, { text: error, rows: [next] })), needsAnswer: true }];
}

const OPENED_TEXT = [
  "The brainstorm is open for this session.",
  "Its one tool `brainstorm` ({record, op, id?, based_on_seq?, reason?, data?}) arrives with the next turn.",
  "Every user turn brings the brainstorm's changes since the last.",
].join(" ");

export const BRAINSTORM = feature({
  name: "brainstorm",
  actions: {
    "brainstorm.get": spec(
      {
        summary: "Read the repository's brainstorm as the user sees it",
        help: [
          "- Answers `{repo, store, logs, graph}`:",
          "  - `logs`: per record (idea, question, decision, plan, specification, point, feedback) its last `seq` and live `items`, highest priority first",
          "  - `graph`: `{nodes: {kind, id, title, state, status, cost, from, missing}[], roots}`: records, plus the waves and tasks of the plans they reached",
          "    - `status`: a question's `open` or `answered` (while a live decision closes it); a plan's from its stores (`factory_plans`): `planned` names none, `landed` all landed, else `building`; else derived for the node's subtree: `parked`, `open`, `decided`, `planned`, `building` or `landed`",
          "    - `state`: a wave's stage, a task's state, an agent's status; null for a record. `missing`: linked ids that name no node",
          "- Refused (`not_found`) when the repository has no brainstorm store",
        ].join("\n"),
      },
      { repo: REPO },
      [],
      false,
    ),
    "brainstorm.call": spec(
      {
        summary: "Add, edit or purge one item of the repository's brainstorm as the user",
        help: [
          "- `id` is the brainstorm item id `<record>-<n>` (e.g. `idea-3`), not a task, wave or scout",
          "- Ops: `add` takes `data`; `edit` takes `id`, `based_on_seq` (the item's seq you last saw) and `data` (only the fields to change); `purge` takes `id`",
          "- `purge` deletes every line of the item from its log, leaving only a purge line: no data of it stays, its id is not reused",
          "- `reason`: optional on every op, stored on the log line",
          "- `data` fields per record (every record also has `from`: ids `<record>-<n>` of live items of any of the seven records it comes from; `priority`: a number, higher first, default 0):",
          "  - idea: `title` (one line), `text`, `priority`",
          "  - question: `title`, `text`; it is answered while a live decision's `from` names it",
          "  - decision: `title`, `text`, `priority`; answers the questions its `from` names",
          "  - plan: `plan_name` (its store name after `<repository's dir name>/`), `approved` `yes` or `no`, `architect` `yes` (the architect writes the contracts between its specifications before their waves start) or `no` (default), `priority`",
          "  - specification: `plan_name`, `title` (a conventional commit title: its wave's), `repo` (absolute path; empty: this one), `today`, `requirements`, `constraints` (each a list of lines), `priority`; the same plan's specifications its `from` names are the ones it builds on",
          "  - point: an open point of a plan's merged wave, written by the factory: `key`, `kind`, `state` (`open`, `closed`, `dropped`), `text`, `file`, `line`, `waveId`, `wave`, `task`, `why`; `from` is its plan record",
          "  - feedback: what cost an agent of a plan's wave runtime or context: `kind`, `what`, `cost`, `suggestion`, `task`, `wave`; `from` is its plan record",
          "- After a write of a plan or specification its approved plan starts: a plan store per repository of its specifications, a wave per specification whose builds-on specifications have theirs (another repository's merged and landed)",
          "  - A newly declared wave gets one quiet plan note naming the specifications of its plan and repository that have a wave but no builds-on path to or from its own (direct or through others): their waves may change the same code side by side, and a `from` link orders them",
          "- After a write the waves of edited specifications get the new goal and title (`waves.update`); a started wave's orchestrator takes it as a goal change",
          "- Answers `{item, started}`: the item after the op (`null` after purge); `started`: `{declared: wave tags, updated: tags of waves whose goal changed, waiting: specification ids}` after a plan or specification write, else null",
          "- Refused:",
          "  - an unknown record or op, `edit`/`purge` without `id`, `edit` without `based_on_seq`, a field the record does not have",
          "  - a ref or `from` id that names no live item of its log",
          "  - a stale edit (the item changed after `based_on_seq`): nothing is written, the message shows the item's changes since",
          "  - an edit of a specification whose wave reviews, merges or merged: nothing is written; add a new specification for the change",
          "  - after the write, when the approved plan cannot start: no specification, an open question on its ideas, a link to no live record, a title that is no conventional commit title, a builds-on cycle, a repository that is no git repository, a reserved plan name, or a foreign store of that name; the item stays written",
        ].join("\n"),
      },
      {
        repo: REPO,
        record: { type: "string", description: "idea, question, decision, plan or specification" },
        op: { type: "string", description: "add, edit or purge" },
        id: { type: "string", description: "The brainstorm item id `<record>-<n>` (edit, purge)" },
        based_on_seq: { type: "number", description: "The item's seq you last saw (edit)" },
        data: { type: "object", description: "The record's field values (add; edit: only those to change)" },
        reason: { type: "string", description: "Why the change is made, stored on the log line" },
      },
      ["record", "op"],
      true,
    ),
    "brainstorm.open": spec(
      {
        summary: "Open the repository's brainstorm for this session",
        help: [
          "- Creates the brainstorm store when missing and marks the calling session as a brainstorm session: it gets the `brainstorm` tool with its next turn and each user turn the brainstorm's changes",
          "- Answers `{repo, store, seqs}`: `seqs` the last seq per record",
          "- Refused without a calling session",
        ].join("\n"),
      },
      { repo: REPO },
      [],
      true,
      (_params, result: { repo: string; store: string; seqs: Record<string, number> }) =>
        card("brainstorm", "quiet", "brainstorm open", {
          rows: [
            { label: "store", text: result.store },
            { label: "seqs", text: Object.entries(result.seqs).map(([name, seq]) => `${name} ${seq}`).join(", ") },
          ],
          text: OPENED_TEXT,
        }),
    ),
  },
  handlers: HANDLERS,
  notices: (items) => (items as readonly PlanView[]).flatMap(architectNotice),
});
