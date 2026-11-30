/**
 * The views' access to the repository's chain (`chain.ts`) as the human role `user`.
 * - `chain.get` reads every log and their links (`chainTree`), `chain.call` runs one of the user's generated tools
 *   through `Log.perform`
 * - `chain.flush` writes an approved plan's specifications as its plan file's goals once no question under their
 *   ideas is open (`flushApprovedPlan` is the planner runner's own flush before each turn)
 * - `chain.get` and `chain.call` have no view: an agent is never offered them, since they write under the user's name;
 *   `chain.flush` has one, so the supervisor can flush when the owner asks
 * - `chain.open` marks the calling session as a factory session of the repository's chain (creating the store);
 *   it has a view, so the supervisor's `factory` tool offers it
 */
import { basename } from "node:path";
import { card } from "./cards.ts";
import { CHAIN_RECORDS, chainTree, findChain, lookChain, markChainSession, openChain, type Chain, type ChainRecordName } from "./chain.ts";
import { primaryOf, type Params } from "./core-shared.ts";
import { feature, REPO, spec } from "./feature.ts";
import { advancePlan } from "./feature-planner.ts";
import { readPlan, type Plan } from "./feature-plans.ts";
import { pendingChanges, writePlanFile, type Goal, type PlanChange } from "./plan-file.ts";
import type { Handlers } from "./feature.ts";
import type { Item } from "./records.ts";
import { FactoryError } from "./util.ts";

const USER_ROLE = "user";

async function chainOf(params: Params, cwd: string | undefined): Promise<Chain> {
  const repo = await primaryOf(params.repo as string, cwd);
  const chain = findChain(repo);
  if (!chain) throw new FactoryError("not_found", `${repo} has no chain store`);
  return chain;
}

const planNameOf = (plan: Plan): string => plan.store.slice(`${basename(plan.repo)}/`.length);

/**
 * The goals an approved plan's specifications make, highest priority first, and the open questions under their ideas
 * (tree order, each once); null: no chain, not approved or no specification.
 */
export async function approvedSpecifications(plan: Plan): Promise<{ goals: Goal[]; openQuestions: Item[] } | null> {
  const chain = findChain(plan.repo);
  if (!chain) return null;
  const planName = planNameOf(plan);
  const { logs } = await lookChain(chain);
  const isApproved = logs.plan.items.some((item) => item.plan_name === planName && item.approved === "yes");
  if (!isApproved) return null;
  const specifications = logs.specification.items.filter((item) => item.plan_name === planName);
  if (specifications.length === 0) return null;
  const planNode = chainTree(logs).plans.find((node) => node.plan_name === planName);
  const questionIds = new Set(planNode?.specifications.flatMap((node) => node.ideas.flatMap((idea) => idea.questions)));
  const openQuestions = [...questionIds]
    .map((questionId) => logs.question.items.find((question) => question.id === questionId) as Item)
    .filter((question) => question.state === "open");
  const goals = specifications.map((item) => ({
    id: item.id,
    title: item.title as string,
    today: item.today as string[],
    requirements: item.requirements as string[],
    constraints: item.constraints as string[],
  }));
  return { goals, openQuestions };
}

/** The planner runner's flush: never over pending plan-file changes, never advances the plan (the runner plans the change). */
export async function flushApprovedPlan(store: string): Promise<void> {
  const plan = await readPlan(store);
  if (plan === undefined) return;
  const approved = await approvedSpecifications(plan);
  if (approved === null || approved.openQuestions.length > 0 || (await pendingChanges(store)).length > 0) return;
  await writePlanFile(store, approved.goals);
}

const HANDLERS: Handlers = {
  "chain.get": async (params, { cwd }) => {
    const look = await lookChain(await chainOf(params, cwd));
    return { ...look, tree: chainTree(look.logs) };
  },
  "chain.call": async (params, { cwd }) => {
    const record = params.record as ChainRecordName;
    const op = params.op as string;
    if (!CHAIN_RECORDS.includes(record)) throw new FactoryError("invalid", `chain.call: ${record} is no chain record`);
    const chain = await chainOf(params, cwd);
    const log = chain.log(record);
    const userOps = log.schema(USER_ROLE).ops.filter((userOp): userOp is Exclude<typeof userOp, "list"> => userOp !== "list");
    const userOp = userOps.find((candidate) => candidate === op);
    if (!userOp) throw new FactoryError("invalid", `chain.call: the user schema offers no ${op} on ${record}`);
    if (userOp !== "add" && params.id === undefined) throw new FactoryError("invalid", `chain.call: ${userOp} needs an id`);
    if (userOp === "edit" && params.based_on_seq === undefined) throw new FactoryError("invalid", "chain.call: edit needs based_on_seq");
    const data = { ...(params.data as Record<string, unknown> | undefined), id: params.id, based_on_seq: params.based_on_seq, reason: params.reason };
    const item = await log.perform(USER_ROLE, userOp, data, USER_ROLE);
    return { item };
  },
  "chain.flush": async (params, { cwd, env, origin }) => {
    const repo = await primaryOf(params.repo as string, cwd);
    const planName = params.plan_name as string;
    const store = `${basename(repo)}/${planName}`;
    const plan = await readPlan(store);
    if (plan === undefined || plan.repo !== repo) throw new FactoryError("not_found", `chain.flush: ${repo} has no plan ${planName}`);
    const approved = await approvedSpecifications(plan);
    if (approved === null) throw new FactoryError("refused", `chain.flush: the plan ${planName} is not approved in ${repo}'s chain or has no specification`);
    if (approved.openQuestions.length > 0) {
      const open = approved.openQuestions.map((question) => `${question.id} (${question.title as string})`).join(", ");
      throw new FactoryError("refused", `chain.flush: the plan ${planName} has open questions: ${open}`);
    }
    const { file, changed, changes } = await writePlanFile(store, approved.goals);
    if (changed) await advancePlan(store, { env, origin });
    return { store, plan_name: planName, at: file.at, goals: file.goals.map((goal) => goal.id), changed, changes };
  },
  "chain.open": async (params, { cwd, origin }) => {
    if (!origin) throw new FactoryError("invalid", "chain.open needs the calling session");
    const repo = await primaryOf(params.repo as string, cwd);
    const chain = await openChain(repo);
    const mark = await markChainSession(origin, repo);
    const lastSeqs = await Promise.all(CHAIN_RECORDS.map(async (name) => (await chain.log(name).since(0)).at(-1)?.seq ?? 0));
    const seqs = Object.fromEntries(CHAIN_RECORDS.map((name, index) => [name, lastSeqs[index]])) as Record<ChainRecordName, number>;
    return { ...mark, seqs };
  },
};

function changeRow(change: PlanChange) {
  const goal = (change.new ?? change.old) as Goal;
  const kind = change.old === null ? "added" : change.new === null ? "removed" : "changed";
  return { label: change.goal, text: `${kind}: ${goal.title}` };
}

const OPENED_TEXT = [
  "The chain is open for this session.",
  "Its one tool `chain` ({record, op, id?, based_on_seq?, reason?, data?}) arrives with the next turn.",
  "Every user turn brings the chain's changes since the last.",
].join(" ");

export const CHAIN = feature({
  name: "chain",
  actions: {
    "chain.get": spec(
      "The repository's chain as the user sees it: every log's last seq and live items, highest priority first, and their links. Answers {repo, store, logs: {idea, question, decision, plan, specification}, tree: {plans, ideas, questions, decisions} (ids only, the items live in logs)}",
      { repo: REPO },
      [],
      false,
    ),
    "chain.call": spec(
      "Run one op of the user role (add, edit or purge) on one record of the repository's chain. Answers {item}, null after purge; a stale edit is refused with the diff",
      {
        repo: REPO,
        record: { type: "string", description: "The record: idea, question, decision, plan or specification" },
        op: { type: "string", description: "add, edit or purge" },
        id: { type: "string", description: "The item (edit, purge)" },
        based_on_seq: { type: "number", description: "The item's seq you last saw (edit)" },
        data: { type: "object", description: "Field values (add, edit)" },
        reason: { type: "string", description: "Why the change is made, stored on the log line" },
      },
      ["record", "op"],
      true,
    ),
    "chain.flush": spec(
      "Write the approved plan's specifications (the chain's plan item with plan_name approved yes) as the whole goal list of its plan file, highest priority first, then advance the plan as after a plans.write. Refused when the plan is not approved, has no specification, a question under its specifications' ideas is still open (named by id and title), or plan-file changes are pending. Answers {store, plan_name, at, goals (the ids in order), changed, changes: {goal, old, new}[]}",
      { repo: REPO, plan_name: { type: "string", description: "The plan's name: its store name after `<repository's dir name>/`" } },
      ["plan_name"],
      true,
      (_params, flushed: { store: string; changed: boolean; changes: PlanChange[] }) =>
        card("action", "quiet", `flushed the approved specifications into ${flushed.store}`, {
          rows: flushed.changes.length > 0 ? flushed.changes.map(changeRow) : [{ label: "changes", text: flushed.changed ? "goals reordered" : "none" }],
        }),
    ),
    "chain.open": spec(
      "Open the repository's chain for this session (creates the store when missing): the session gets the `chain` tool and each user turn the chain's changes. Answers {repo, store, seqs}",
      { repo: REPO },
      [],
      true,
      (_params, result: { repo: string; store: string; seqs: Record<string, number> }) =>
        card("chain", "quiet", "chain open", {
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
