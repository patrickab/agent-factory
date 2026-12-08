/**
 * The views' access to the repository's brainstorm (`brainstorm.ts`) as the human role `user`.
 * - `brainstorm.get` reads every log and their relation graph, `brainstorm.call` runs one of the user's generated tools
 *   through `Log.perform`
 * - `brainstorm.flush` writes an approved plan's specifications as its plan file's goals once no question under their
 *   ideas is open (`flushApprovedPlan` is the planner runner's own flush before each turn)
 * - `brainstorm.get` and `brainstorm.call` have no view: an agent is never offered them, since they write under the user's name;
 *   `brainstorm.flush` has one, so the supervisor can flush when the owner asks
 * - `brainstorm.open` marks the calling session as a factory session of the repository's brainstorm (creating the store);
 *   it has a view, so the supervisor's `factory` tool offers it
 */
import { basename } from "node:path";
import { card } from "./cards.ts";
import { brainstormAnswer } from "./wave-views.ts";
import { BRAINSTORM_RECORDS, findBrainstorm, lookBrainstorm, markBrainstormSession, openBrainstorm, type Brainstorm, type BrainstormRecordName } from "./brainstorm.ts";
import { recordGraph, type GraphNode } from "./brainstorm-graph.ts";
import { primaryOf, type Params } from "./core-shared.ts";
import { feature, REPO, spec } from "./feature.ts";
import { advancePlan } from "./feature-planner.ts";
import { readPlan } from "./feature-plans.ts";
import { pendingChanges, writePlanFile, type Goal, type PlanChange } from "./plan-file.ts";
import type { Handlers } from "./feature.ts";
import type { Item } from "memory-store";
import { FactoryError } from "./util.ts";

const USER_ROLE = "user";

async function brainstormOf(params: Params, cwd: string | undefined): Promise<Brainstorm> {
  const repo = await primaryOf(params.repo as string, cwd);
  const brainstorm = findBrainstorm(repo);
  if (!brainstorm) throw new FactoryError("not_found", `${repo} has no brainstorm store`);
  return brainstorm;
}

type ApprovedPlan = { plan: Item; goals: Goal[]; openQuestions: GraphNode[]; missingLinks: string[] };

/**
 * The approved plan record and the goals its specifications make, highest priority first; null: not approved or no specification.
 * - `openQuestions`: the open questions on the ideas the specifications realise
 * - `missingLinks`: ids the specifications link to that name no live record
 */
async function approvedSpecifications(brainstorm: Brainstorm, planName: string): Promise<ApprovedPlan | null> {
  const { logs } = await lookBrainstorm(brainstorm);
  const plan = logs.plan.items.find((item) => item.plan_name === planName && item.approved === "yes");
  if (plan === undefined) return null;
  const specifications = logs.specification.items.filter((item) => item.plan_name === planName);
  if (specifications.length === 0) return null;
  const graph = recordGraph(logs);
  const specificationIds = new Set(specifications.map((item) => item.id));
  const ideaIds = new Set(specifications.flatMap((item) => item.ideas as string[]));
  const isOpenQuestionOnIdeas = (node: GraphNode) => node.kind === "question" && node.status === "open" && node.from.some((id) => ideaIds.has(id));
  const openQuestions = graph.nodes.filter(isOpenQuestionOnIdeas);
  const missingLinks = graph.nodes.filter((node) => specificationIds.has(node.id)).flatMap((node) => node.missing);
  const goals = specifications.map((item) => ({
    id: item.id,
    title: item.title as string,
    today: item.today as string[],
    requirements: item.requirements as string[],
    constraints: item.constraints as string[],
    from: [item.id],
  }));
  return { plan, goals, openQuestions, missingLinks };
}

/** The planner runner's flush: never over pending plan-file changes, never advances the plan (the runner plans the change). */
export async function flushApprovedPlan(store: string): Promise<void> {
  const plan = await readPlan(store);
  if (plan === undefined) return;
  const brainstorm = findBrainstorm(plan.repo);
  if (brainstorm === null) return;
  const approved = await approvedSpecifications(brainstorm, plan.store.slice(`${basename(plan.repo)}/`.length));
  const isFlushable = approved !== null && approved.openQuestions.length === 0 && approved.missingLinks.length === 0;
  if (!isFlushable || (await pendingChanges(store)).length > 0) return;
  await writePlanFile(store, approved.goals);
}

/** Adds `store` to the plan record's `factory_plans`; refused when the record changed since `plan` was read. */
async function recordFactoryPlan(planLog: Brainstorm["logs"]["plan"], plan: Item, store: string): Promise<void> {
  const factoryPlans = plan.factory_plans as string[];
  if (factoryPlans.includes(store)) return;
  await planLog.edit(plan.id, { factory_plans: [...factoryPlans, store] }, "factory", plan.seq, `flushed into ${store}`);
}

const HANDLERS: Handlers = {
  "brainstorm.get": async (params, { cwd }) => {
    const look = await lookBrainstorm(await brainstormOf(params, cwd));
    return brainstormAnswer(look);
  },
  "brainstorm.call": async (params, { cwd }) => {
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
    const item = await log.perform(USER_ROLE, userOp, data, USER_ROLE);
    return { item };
  },
  "brainstorm.flush": async (params, { cwd, env, origin }) => {
    const brainstorm = await brainstormOf(params, cwd);
    const repo = brainstorm.repo;
    const targetRepo = params.target === undefined ? repo : await primaryOf(params.target as string, cwd);
    const planName = params.plan_name as string;
    const store = `${basename(targetRepo)}/${planName}`;
    const plan = await readPlan(store);
    if (plan === undefined || plan.repo !== targetRepo) throw new FactoryError("not_found", `brainstorm.flush: ${targetRepo} has no plan ${planName}`);
    const approved = await approvedSpecifications(brainstorm, planName);
    if (approved === null) throw new FactoryError("refused", `brainstorm.flush: the plan ${planName} is not approved in ${repo}'s brainstorm or has no specification`);
    if (approved.missingLinks.length > 0) {
      throw new FactoryError("refused", `brainstorm.flush: the plan ${planName}'s specifications link to ${approved.missingLinks.join(", ")}, which name no live brainstorm record`);
    }
    if (approved.openQuestions.length > 0) {
      const open = approved.openQuestions.map((question) => `${question.id} (${question.title})`).join(", ");
      throw new FactoryError("refused", `brainstorm.flush: the plan ${planName} has open questions: ${open}`);
    }
    const { file, changed, changes } = await writePlanFile(store, approved.goals);
    await recordFactoryPlan(brainstorm.logs.plan, approved.plan, store);
    if (changed) await advancePlan(store, { env, origin });
    return { store, plan_name: planName, at: file.at, goals: file.goals.map((goal) => goal.id), changed, changes };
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

function changeRow(change: PlanChange) {
  const goal = (change.new ?? change.old) as Goal;
  const kind = change.old === null ? "added" : change.new === null ? "removed" : "changed";
  return { label: change.goal, text: `${kind}: ${goal.title}` };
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
          "  - `logs`: per record (idea, question, decision, plan, specification) its last `seq` and live `items`, highest priority first",
          "  - `graph`: `{nodes: {kind, id, title, state, status, cost, from, missing}[], roots}`: records, plus the waves and tasks of the plans they reached",
          "    - `status`: a question's `open` or `answered` (while a live decision closes it); else derived for the node's subtree: `parked`, `open`, `decided`, `planned`, `building` or `landed`",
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
          "- `data` fields per record (every record also has `from`: ids `<record>-<n>` of live items of any of the five records it comes from; `priority`: a number, higher first, default 0):",
          "  - idea: `title` (one line), `text`, `priority`",
          "  - question: `title`, `text`, `idea` (ids of ideas); it is answered while a live decision lists it in `closes_questions`",
          "  - decision: `title`, `text`, `closes_questions` (ids of questions it answers), `ideas` (ids of ideas), `priority`",
          "  - plan: `plan_name` (its store name after `<repository's dir name>/`), `approved` `yes` or `no`, `priority`",
          "  - specification: `plan_name`, `title`, `ideas` (ids), `today`, `requirements`, `constraints` (each a list of lines), `priority`",
          "- Answers `{item}`: the item after the op; `null` after purge",
          "- Refused:",
          "  - an unknown record or op, `edit`/`purge` without `id`, `edit` without `based_on_seq`, a field the record does not have",
          "  - a ref or `from` id that names no live item of its log",
          "  - a stale edit (the item changed after `based_on_seq`): nothing is written, the message shows the item's changes since",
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
    "brainstorm.flush": spec(
      {
        summary: "Write an approved plan's brainstorm specifications as its plan file's goals",
        help: [
          "- The plan is approved when the brainstorm's plan item with this `plan_name` has `approved: yes`; its specifications become the whole goal list, highest priority first, each goal's `from` its specification id",
          "- `target`: another repository whose plan receives the goals; the brainstorm's plan record lists that store in `factory_plans`, which no other write sets",
          "- When the goals changed, the plan advances as after a `plans.write`",
          "- Answers `{store, plan_name, at, goals: goal ids in order, changed, changes: {goal, old, new}[]}` (`old`/`new`: the whole goal before and after, null when absent)",
          "- Refused when:",
          "  - the target repository has no plan of this name (`not_found`)",
          "  - the plan is not approved or has no specification",
          "  - a question under its specifications' ideas is still open (named by id and title)",
          "  - a specification links to an id of no live record (named)",
          "  - plan-file changes are pending",
        ].join("\n"),
      },
      {
        repo: REPO,
        plan_name: { type: "string", description: "The plan's store name after `<repository's dir name>/`" },
        target: { type: "string", description: "Repository whose plan is written (default: the brainstorm's own); the plan record keeps that store in `factory_plans`" },
      },
      ["plan_name"],
      true,
      (_params, flushed: { store: string; changed: boolean; changes: PlanChange[] }) =>
        card("action", "quiet", `flushed the approved specifications into ${flushed.store}`, {
          rows: flushed.changes.length > 0 ? flushed.changes.map(changeRow) : [{ label: "changes", text: flushed.changed ? "goals reordered" : "none" }],
        }),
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
});
