/**
 * The repository's chain: one store `<repo dir>/chain` of five Logs (idea, question, decision, plan, specification),
 * shared by every session of the repository, and the roles that see them.
 * The role tables live here, not in records.ts: they name this repository's Logs, and records.ts cannot import
 * this module without a cycle. Every refs field is checked against the log it points into; `chainTree` answers the links as one tree of ids.
 * Provides `openChain`, `findChain`, `chainTree`, `lookChain`, `chainStore`, the session marks `markChainSession`/`chainSession`; consumes records.ts's primitive.
 */
import { existsSync, readFileSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { basename, join } from "node:path";
import { choice, line, lines, Log, priority, record, refs, Role, schema, text, type Field, type Item, type RecordType } from "./records.ts";
import { memoryStoreRoot } from "./store.ts";
import { factoryHome } from "./settings.ts";
import { FactoryError, writeAtomic } from "./util.ts";

const ideaRecord = record("idea", {
  describe: "An idea for the repository, before it is worked out; it stays when questions are added to it.",
  fields: {
    title: line({ describe: "the idea in one line" }),
    text: text({ describe: "what the idea is about" }),
    priority: priority({ describe: "ordering, higher first" }),
  },
});

const questionRecord = record("question", {
  describe: "A question raised by an idea; it stays when a decision answers it, its state then says answered.",
  fields: {
    title: line({ describe: "the question in one line" }),
    text: text({ describe: "what must be settled" }),
    idea: refs(ideaRecord, { describe: "ids of the ideas the question belongs to" }),
    state: choice(["open", "answered"], { describe: "open until a decision answers it" }),
  },
});

const decisionRecord = record("decision", {
  describe: "A decision taken; it answers the questions it settles and bears on ideas. A changed decision is an edit of it, with a reason.",
  fields: {
    title: line({ describe: "the decision in one line" }),
    text: text({ describe: "what was decided and why" }),
    closes_questions: refs(questionRecord, { describe: "ids of the questions this decision answers" }),
    ideas: refs(ideaRecord, { describe: "ids of the ideas this decision bears on" }),
    priority: priority({ describe: "ordering, higher first" }),
  },
});

const planRecord = record("plan", {
  describe: "A plan the specifications are sent to once approved.",
  fields: {
    plan_name: line({ describe: "the plan's name" }),
    approved: choice(["yes", "no"], { describe: "yes once the user approved the plan" }),
    priority: priority({ describe: "ordering, higher first" }),
  },
});

const specificationRecord = record("specification", {
  describe: "A goal of a plan: what is today, what must hold, and its limits; it stays beside the decisions it rests on until its plan is flushed.",
  fields: {
    plan_name: line({ describe: "the plan the specification belongs to" }),
    title: line({ describe: "the goal in one line" }),
    ideas: refs(ideaRecord, { describe: "ids of the ideas this specification realises" }),
    today: lines({ describe: "how things are today" }),
    requirements: lines({ describe: "what must hold when done" }),
    constraints: lines({ describe: "limits the work must keep" }),
    priority: priority({ describe: "ordering, higher first" }),
  },
});

export const CHAIN_RECORDS = ["idea", "question", "decision", "plan", "specification"] as const;
export type ChainRecordName = (typeof CHAIN_RECORDS)[number];
export type ChainRoleName = "user" | "supervisor" | "planner";

type DecisionFields = typeof decisionRecord.fields;
type QuestionFields = typeof questionRecord.fields;
type Fields = Record<string, Field>;
type Changes<F extends Fields> = Parameters<Log<F>["add"]>[0];

/** A log whose refs fields must name live items of the logs they point into, checked before anything is written. */
class LinkedLog<F extends Fields> extends Log<F> {
  constructor(owner: RecordType<F>, file: string, schemas: ConstructorParameters<typeof Log<F>>[2], private readonly targets: Partial<Record<keyof F, Log>>) {
    super(owner, file, schemas);
  }

  override async add(data: Changes<F>, by: string, reason?: string): Promise<Item<F>> {
    await this.requireKnownLinks(data);
    return super.add(data, by, reason);
  }

  override async edit(id: string, changes: Changes<F>, by: string, based_on_seq: number, reason?: string): Promise<Item<F>> {
    await this.requireKnownLinks(changes);
    return super.edit(id, changes, by, based_on_seq, reason);
  }

  private async requireKnownLinks(values: Changes<F>): Promise<void> {
    for (const [fieldName, target] of Object.entries(this.targets) as [string, Log][]) {
      const linkedIds = (values as Record<string, string[] | undefined>)[fieldName];
      if (!linkedIds) continue;
      const known = new Set((await target.state()).map((item) => item.id));
      const unknown = linkedIds.find((linkedId) => !known.has(linkedId));
      if (unknown) throw new FactoryError("invalid", `${this.record.name} ${fieldName} names ${unknown}, which is no ${target.record.name} of this chain`);
    }
  }
}

/** The decision log: checks its links and answers the open questions it closes. */
class DecisionLog extends LinkedLog<DecisionFields> {
  constructor(file: string, schemas: ConstructorParameters<typeof Log<DecisionFields>>[2], private readonly questions: Log<QuestionFields>, ideas: Log) {
    super(decisionRecord, file, schemas, { closes_questions: questions as unknown as Log, ideas });
  }

  override async add(data: Changes<DecisionFields>, by: string, reason?: string): Promise<Item<DecisionFields>> {
    const decision = await super.add(data, by, reason);
    await this.answerQuestions(decision, by);
    return decision;
  }

  override async edit(id: string, changes: Changes<DecisionFields>, by: string, based_on_seq: number, reason?: string): Promise<Item<DecisionFields>> {
    const decision = await super.edit(id, changes, by, based_on_seq, reason);
    if (changes.closes_questions) await this.answerQuestions({ ...decision, closes_questions: changes.closes_questions }, by);
    return decision;
  }

  private async answerQuestions(decision: Pick<Item<DecisionFields>, "id" | "closes_questions">, by: string): Promise<void> {
    for (const questionId of decision.closes_questions) {
      const question = await this.questions.get(questionId);
      if (question?.state === "open") await this.questions.edit(questionId, { state: "answered" }, by, question.seq, `answered by ${decision.id}`);
    }
  }
}

export type Chain = {
  repo: string;
  store: string;
  logs: {
    idea: Log<typeof ideaRecord.fields>;
    question: Log<typeof questionRecord.fields>;
    decision: Log<DecisionFields>;
    plan: Log<typeof planRecord.fields>;
    specification: Log<typeof specificationRecord.fields>;
  };
  /** The log of `name`, typed without its record's fields. */
  log(name: ChainRecordName): Log;
  role(name: ChainRoleName): Role;
};

const PLANNER_RECORDS: readonly ChainRecordName[] = ["decision", "specification"];

const SUPERVISOR_OPS: ("add" | "edit" | "list")[] = ["add", "edit", "list"];
const USER_OPS: ("add" | "edit" | "purge")[] = ["add", "edit", "purge"];

/** One schema per role that sees the record, every field in the record's order. */
function roleSchemas(owner: RecordType) {
  const fields = Object.values(owner.fields);
  const schemas: Record<string, ReturnType<typeof schema>> = {
    supervisor: schema({ fields, ops: SUPERVISOR_OPS }),
    user: schema({ fields, ops: USER_OPS }),
  };
  if (PLANNER_RECORDS.includes(owner.name as ChainRecordName)) schemas.planner = schema({ fields, ops: ["list"] });
  return schemas;
}

export function chainStore(repo: string): string {
  return `${basename(repo)}/chain`;
}

const runDirectory = (repo: string): string => join(memoryStoreRoot(), chainStore(repo), "run");

const chains = new Map<string, Chain>();

function chainOf(repo: string): Chain {
  const known = chains.get(repo);
  if (known) return known;
  const fileOf = (name: ChainRecordName): string => join(runDirectory(repo), `${name}.jsonl`);
  const idea = new Log(ideaRecord, fileOf("idea"), roleSchemas(ideaRecord));
  const ideaTarget = idea as unknown as Log;
  const question = new LinkedLog(questionRecord, fileOf("question"), roleSchemas(questionRecord), { idea: ideaTarget });
  const logs: Chain["logs"] = {
    idea,
    question,
    decision: new DecisionLog(fileOf("decision"), roleSchemas(decisionRecord), question, ideaTarget),
    plan: new Log(planRecord, fileOf("plan"), roleSchemas(planRecord)),
    specification: new LinkedLog(specificationRecord, fileOf("specification"), roleSchemas(specificationRecord), { ideas: ideaTarget }),
  };
  const chain: Chain = {
    repo,
    store: chainStore(repo),
    logs,
    log: (name) => logs[name] as unknown as Log,
    role(name) {
      const seen = name === "planner" ? PLANNER_RECORDS : CHAIN_RECORDS;
      return new Role(name, seen.map((recordName) => [chain.log(recordName), name]));
    },
  };
  chains.set(repo, chain);
  return chain;
}

/** The chain of `repo` (its primary checkout), its store created when missing. */
export async function openChain(repo: string): Promise<Chain> {
  await mkdir(runDirectory(repo), { recursive: true });
  return chainOf(repo);
}

/** The chain of `repo`, or null when it has no chain store. */
export function findChain(repo: string): Chain | null {
  return existsSync(runDirectory(repo)) ? chainOf(repo) : null;
}

/** `items` highest `priorityField` first; stable, so equal priorities keep add order. */
export function byPriorityFirst<T extends Record<string, unknown>>(items: T[], priorityField: string): T[] {
  return items.toSorted((a, b) => (b[priorityField] as number) - (a[priorityField] as number));
}

export type ChainMark = { repo: string; store: string };

/** The mark of a factory session: keyed by origin, so it survives reloads and branches of the session. */
function markPath(origin: string): string {
  if (origin === "" || origin === "." || origin === "..") throw new FactoryError("invalid", `"${origin}" is no session id`);
  return join(factoryHome(), "chain-sessions", `${encodeURIComponent(origin)}.json`);
}

/** Make `origin` a factory session of the chain of `repo`; a later call overwrites: a session works with the chain it opened last. */
export async function markChainSession(origin: string, repo: string): Promise<ChainMark> {
  const mark = { repo, store: chainStore(repo) };
  await writeAtomic(markPath(origin), JSON.stringify(mark));
  return mark;
}

/** The chain `origin` opened, null for an ordinary session. */
export function chainSession(origin: string): ChainMark | null {
  const path = markPath(origin);
  return existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as ChainMark) : null;
}

export type ChainLog = { seq: number; items: Item[] };
export type ChainLook = { repo: string; store: string; logs: Record<ChainRecordName, ChainLog> };

/** The log's live items, highest priority first (stable, so equal priorities keep add order). */
export async function itemsByPriority(log: Log): Promise<Item[]> {
  const priorityField = Object.values(log.record.fields).find((field) => field.kind === "priority");
  const items = await log.state();
  if (!priorityField) return items;
  return byPriorityFirst(items, priorityField.name);
}

async function logView(log: Log): Promise<ChainLog> {
  const actions = await log.since(0);
  const seq = actions.at(-1)?.seq ?? 0;
  return { seq, items: await itemsByPriority(log) };
}

/** Every log of the chain as the user sees it. */
export async function lookChain(chain: Chain): Promise<ChainLook> {
  const views = await Promise.all(CHAIN_RECORDS.map((name) => logView(chain.log(name))));
  const logs = Object.fromEntries(CHAIN_RECORDS.map((name, index) => [name, views[index]])) as Record<ChainRecordName, ChainLog>;
  return { repo: chain.repo, store: chain.store, logs };
}

/** The chain of the session's mark; null for an ordinary session or a chain without store (never creates one). */
export async function sessionChainLook(origin: string): Promise<ChainLook | null> {
  const mark = chainSession(origin);
  if (!mark) return null;
  const chain = findChain(mark.repo);
  return chain ? lookChain(chain) : null;
}

export type ChainIdeaNode = { idea: string; questions: string[]; decisions: string[] };
export type ChainSpecificationNode = { specification: string; ideas: ChainIdeaNode[] };
export type ChainPlanNode = { plan_name: string; plan: string | null; specifications: ChainSpecificationNode[] };
export type ChainTree = { plans: ChainPlanNode[]; ideas: ChainIdeaNode[]; questions: string[]; decisions: string[] };

/** The chain's links as one tree of ids; every live item appears at least once, ids of no live item are skipped. */
export function chainTree(logs: ChainLook["logs"]): ChainTree {
  const ids = (refIds: unknown): string[] => refIds as string[];
  const ideaIds = new Set(logs.idea.items.map((item) => item.id));
  const isLinkedToIdea = (refIds: unknown): boolean => ids(refIds).some((ideaId) => ideaIds.has(ideaId));

  const ideaNode = (ideaId: string): ChainIdeaNode => {
    const questions = logs.question.items.filter((question) => ids(question.idea).includes(ideaId)).map((question) => question.id);
    const isDecisionOfIdea = (decision: Item): boolean =>
      ids(decision.ideas).includes(ideaId) || ids(decision.closes_questions).some((questionId) => questions.includes(questionId));
    const decisions = logs.decision.items.filter(isDecisionOfIdea).map((decision) => decision.id);
    return { idea: ideaId, questions, decisions };
  };

  const specifications = logs.specification.items;
  const specificationNode = (specification: Item): ChainSpecificationNode => ({
    specification: specification.id,
    ideas: ids(specification.ideas).filter((ideaId) => ideaIds.has(ideaId)).map(ideaNode),
  });
  const planNames = [...new Set([...logs.plan.items, ...specifications].map((item) => item.plan_name as string))];
  const plans = planNames.map((planName) => ({
    plan_name: planName,
    plan: logs.plan.items.find((plan) => plan.plan_name === planName)?.id ?? null,
    specifications: specifications.filter((specification) => specification.plan_name === planName).map(specificationNode),
  }));

  const specifiedIdeaIds = new Set(specifications.flatMap((specification) => ids(specification.ideas)));
  const questionIdsOfIdeas = new Set(logs.question.items.filter((question) => isLinkedToIdea(question.idea)).map((question) => question.id));
  const isUnlinkedDecision = (decision: Item): boolean =>
    !isLinkedToIdea(decision.ideas) && !ids(decision.closes_questions).some((questionId) => questionIdsOfIdeas.has(questionId));
  return {
    plans,
    ideas: logs.idea.items.filter((idea) => !specifiedIdeaIds.has(idea.id)).map((idea) => ideaNode(idea.id)),
    questions: logs.question.items.filter((question) => !isLinkedToIdea(question.idea)).map((question) => question.id),
    decisions: logs.decision.items.filter(isUnlinkedDecision).map((decision) => decision.id),
  };
}
