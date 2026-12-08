/**
 * The repository's brainstorm: one store `<repo dir>/brainstorm` of five Logs (idea, question, decision, plan, specification),
 * shared by every session of the repository, and the roles that see them.
 * The role tables live here, not in memory-store's log: they name this repository's Logs, which the package cannot know
 * Every refs field and every `from` id is checked against the log it points into; `brainstormTree` answers the links as one tree of ids.
 * Registers its five logs for placeholders (`registerLog`) at module load.
 * Provides `openBrainstorm`, `findBrainstorm`, `brainstormTree`, `lookBrainstorm`, `brainstormStore`, the session marks `markBrainstormSession`/`brainstormSession`; consumes memory-store's log primitive.
 */
import { existsSync, readFileSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { basename, join } from "node:path";
import { choice, line, lines, Log, priority, record, refs, registerLog, Role, schema, text, type Field, type Item, type RecordType } from "memory-store";
import { memoryStoreRoot } from "./store.ts";
import { factoryHome } from "./settings.ts";
import { FactoryError, writeAtomic } from "./util.ts";

/** Each record gets its own `from` field: `record()` names the field object it is given. */
const fromField = () => lines({ describe: "ids of the ideas, questions, decisions, plans or specifications this record comes from" });

const ideaRecord = record("idea", {
  describe: "An idea for the repository, before it is worked out; it stays when questions are added to it.",
  fields: {
    title: line({ describe: "the idea in one line" }),
    text: text({ describe: "what the idea is about" }),
    priority: priority({ describe: "ordering, higher first" }),
    parked: choice(["yes", "no"], { describe: "yes while the owner has set the idea aside", initial: "no" }),
    from: fromField(),
  },
});

const questionRecord = record("question", {
  describe: "A question raised by an idea; it stays when a decision answers it, its state then says answered.",
  fields: {
    title: line({ describe: "the question in one line" }),
    text: text({ describe: "what must be settled" }),
    idea: refs(ideaRecord, { describe: "ids of the ideas the question belongs to" }),
    state: choice(["open", "answered"], { describe: "open until a decision answers it", initial: "open" }),
    from: fromField(),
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
    from: fromField(),
  },
});

const planRecord = record("plan", {
  describe: "A plan the specifications are sent to once approved.",
  fields: {
    plan_name: line({ describe: "the plan's name" }),
    approved: choice(["yes", "no"], { describe: "yes once the user approved the plan" }),
    factory_plans: lines({ describe: "factory plan stores this plan became (`<repo dir>/<name>`, any repository); flush records its own" }),
    priority: priority({ describe: "ordering, higher first" }),
    from: fromField(),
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
    from: fromField(),
  },
});

export const BRAINSTORM_RECORDS = ["idea", "question", "decision", "plan", "specification"] as const;
export type BrainstormRecordName = (typeof BRAINSTORM_RECORDS)[number];
export type BrainstormRoleName = "user" | "supervisor" | "planner";

type DecisionFields = typeof decisionRecord.fields;
type QuestionFields = typeof questionRecord.fields;
type Fields = Record<string, Field>;
type Changes<F extends Fields> = Parameters<Log<F>["add"]>[0];

type LogOf = (name: BrainstormRecordName) => Log;

/** A log whose refs fields and `from` ids must name live items of the logs they point into, checked before anything is written. */
class LinkedLog<F extends Fields> extends Log<F> {
  constructor(
    owner: RecordType<F>,
    file: string,
    schemas: ConstructorParameters<typeof Log<F>>[2],
    private readonly logOf: LogOf,
    private readonly targets: Partial<Record<keyof F, BrainstormRecordName>> = {},
  ) {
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
    const linkedIdsOf = (fieldName: string) => (values as Record<string, string[] | undefined>)[fieldName];
    for (const [fieldName, targetName] of Object.entries(this.targets) as [string, BrainstormRecordName][]) {
      const linkedIds = linkedIdsOf(fieldName);
      if (!linkedIds) continue;
      const target = this.logOf(targetName);
      const known = new Set((await target.state()).map((item) => item.id));
      const unknown = linkedIds.find((linkedId) => !known.has(linkedId));
      if (unknown) throw new FactoryError("invalid", `${this.record.name} ${fieldName} names ${unknown}, which is no ${target.record.name} of this brainstorm`);
    }
    for (const fromId of linkedIdsOf("from") ?? []) await this.requireLiveItem(fromId);
  }

  private async requireLiveItem(id: string): Promise<void> {
    const recordName = id.slice(0, id.lastIndexOf("-"));
    const isBrainstormRecord = (BRAINSTORM_RECORDS as readonly string[]).includes(recordName);
    if (!isBrainstormRecord) throw new FactoryError("invalid", `${this.record.name} from names ${id}, which is no brainstorm record`);
    const known = (await this.logOf(recordName as BrainstormRecordName).state()).some((item) => item.id === id);
    if (!known) throw new FactoryError("invalid", `${this.record.name} from names ${id}, which is no ${recordName} of this brainstorm`);
  }
}

/** The decision log: checks its links and answers the open questions it closes. */
class DecisionLog extends LinkedLog<DecisionFields> {
  constructor(file: string, schemas: ConstructorParameters<typeof Log<DecisionFields>>[2], private readonly questions: Log<QuestionFields>, logOf: LogOf) {
    super(decisionRecord, file, schemas, logOf, { closes_questions: "question", ideas: "idea" });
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

export type Brainstorm = {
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
  log(name: BrainstormRecordName): Log;
  role(name: BrainstormRoleName): Role;
};

const PLANNER_RECORDS: readonly BrainstormRecordName[] = ["decision", "specification"];

const SUPERVISOR_OPS: ("add" | "edit" | "list")[] = ["add", "edit", "list"];
const USER_OPS: ("add" | "edit" | "purge")[] = ["add", "edit", "purge"];

/** One schema per role that sees the record, every field in the record's order. */
function roleSchemas(owner: RecordType) {
  const fields = Object.values(owner.fields);
  const schemas: Record<string, ReturnType<typeof schema>> = {
    supervisor: schema({ fields, ops: SUPERVISOR_OPS }),
    user: schema({ fields, ops: USER_OPS }),
  };
  if (PLANNER_RECORDS.includes(owner.name as BrainstormRecordName)) schemas.planner = schema({ fields, ops: ["list"] });
  return schemas;
}

export function brainstormStore(repo: string): string {
  return `${basename(repo)}/brainstorm`;
}

const runDirectory = (repo: string): string => join(memoryStoreRoot(), brainstormStore(repo), "run");

const brainstorms = new Map<string, Brainstorm>();

function brainstormOf(repo: string): Brainstorm {
  const known = brainstorms.get(repo);
  if (known) return known;
  const fileOf = (name: BrainstormRecordName): string => join(runDirectory(repo), `${name}.jsonl`);
  // SAFETY: logOf callers use only the record-independent Log API, never record fields
  const logOf: LogOf = (name) => logs[name] as unknown as Log;
  const question = new LinkedLog(questionRecord, fileOf("question"), roleSchemas(questionRecord), logOf, { idea: "idea" });
  const logs: Brainstorm["logs"] = {
    idea: new LinkedLog(ideaRecord, fileOf("idea"), roleSchemas(ideaRecord), logOf),
    question,
    decision: new DecisionLog(fileOf("decision"), roleSchemas(decisionRecord), question, logOf),
    plan: new LinkedLog(planRecord, fileOf("plan"), roleSchemas(planRecord), logOf),
    specification: new LinkedLog(specificationRecord, fileOf("specification"), roleSchemas(specificationRecord), logOf, { ideas: "idea" }),
  };
  const brainstorm: Brainstorm = {
    repo,
    store: brainstormStore(repo),
    logs,
    log: logOf,
    role(name) {
      const seen = name === "planner" ? PLANNER_RECORDS : BRAINSTORM_RECORDS;
      return new Role(name, seen.map((recordName) => [brainstorm.log(recordName), name]));
    },
  };
  brainstorms.set(repo, brainstorm);
  return brainstorm;
}

const RECORD_OF: Record<BrainstormRecordName, RecordType> = { idea: ideaRecord, question: questionRecord, decision: decisionRecord, plan: planRecord, specification: specificationRecord };
for (const name of BRAINSTORM_RECORDS) registerLog(RECORD_OF[name], (repo) => brainstormOf(repo).log(name));

/** The brainstorm of `repo` (its primary checkout), its store created when missing. */
export async function openBrainstorm(repo: string): Promise<Brainstorm> {
  await mkdir(runDirectory(repo), { recursive: true });
  return brainstormOf(repo);
}

/** The brainstorm of `repo`, or null when it has no brainstorm store. */
export function findBrainstorm(repo: string): Brainstorm | null {
  return existsSync(runDirectory(repo)) ? brainstormOf(repo) : null;
}

/** `items` highest `priorityField` first; stable, so equal priorities keep add order. */
export function byPriorityFirst<T extends Record<string, unknown>>(items: T[], priorityField: string): T[] {
  return items.toSorted((a, b) => (b[priorityField] as number) - (a[priorityField] as number));
}

export type BrainstormMark = { repo: string; store: string };

/** The mark of a factory session: keyed by origin, so it survives reloads and branches of the session. */
function markPath(origin: string): string {
  if (origin === "" || origin === "." || origin === "..") throw new FactoryError("invalid", `"${origin}" is no session id`);
  return join(factoryHome(), "brainstorm-sessions", `${encodeURIComponent(origin)}.json`);
}

/** Make `origin` a factory session of the brainstorm of `repo`; a later call overwrites: a session works with the brainstorm it opened last. */
export async function markBrainstormSession(origin: string, repo: string): Promise<BrainstormMark> {
  const mark = { repo, store: brainstormStore(repo) };
  await writeAtomic(markPath(origin), JSON.stringify(mark));
  return mark;
}

/** The brainstorm `origin` opened, null for an ordinary session. */
export function brainstormSession(origin: string): BrainstormMark | null {
  const path = markPath(origin);
  return existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as BrainstormMark) : null;
}

export type BrainstormLog = { seq: number; items: Item[] };
export type BrainstormLook = { repo: string; store: string; logs: Record<BrainstormRecordName, BrainstormLog> };

/** The log's live items, highest priority first (stable, so equal priorities keep add order). */
export async function itemsByPriority(log: Log): Promise<Item[]> {
  const priorityField = Object.values(log.record.fields).find((field) => field.kind === "priority");
  const items = await log.state();
  if (!priorityField) return items;
  return byPriorityFirst(items, priorityField.name);
}

async function logView(log: Log): Promise<BrainstormLog> {
  const actions = await log.since(0);
  const seq = actions.at(-1)?.seq ?? 0;
  return { seq, items: await itemsByPriority(log) };
}

/** Every log of the brainstorm as the user sees it. */
export async function lookBrainstorm(brainstorm: Brainstorm): Promise<BrainstormLook> {
  const views = await Promise.all(BRAINSTORM_RECORDS.map((name) => logView(brainstorm.log(name))));
  const logs = Object.fromEntries(BRAINSTORM_RECORDS.map((name, index) => [name, views[index]])) as Record<BrainstormRecordName, BrainstormLog>;
  return { repo: brainstorm.repo, store: brainstorm.store, logs };
}

/** The brainstorm of the session's mark; null for an ordinary session or a brainstorm without store (never creates one). */
export async function sessionBrainstormLook(origin: string): Promise<BrainstormLook | null> {
  const mark = brainstormSession(origin);
  if (!mark) return null;
  const brainstorm = findBrainstorm(mark.repo);
  return brainstorm ? lookBrainstorm(brainstorm) : null;
}

export type BrainstormIdeaNode = { idea: string; questions: string[]; decisions: string[] };
export type BrainstormSpecificationNode = { specification: string; ideas: BrainstormIdeaNode[] };
export type BrainstormPlanNode = { plan_name: string; plan: string | null; specifications: BrainstormSpecificationNode[] };
export type BrainstormTree = { plans: BrainstormPlanNode[]; ideas: BrainstormIdeaNode[]; questions: string[]; decisions: string[] };

/** The brainstorm's links as one tree of ids; every live item appears at least once, ids of no live item are skipped. */
export function brainstormTree(logs: BrainstormLook["logs"]): BrainstormTree {
  const ids = (refIds: unknown): string[] => refIds as string[];
  const ideaIds = new Set(logs.idea.items.map((item) => item.id));
  const isLinkedToIdea = (refIds: unknown): boolean => ids(refIds).some((ideaId) => ideaIds.has(ideaId));

  const ideaNode = (ideaId: string): BrainstormIdeaNode => {
    const questions = logs.question.items.filter((question) => ids(question.idea).includes(ideaId)).map((question) => question.id);
    const isDecisionOfIdea = (decision: Item): boolean =>
      ids(decision.ideas).includes(ideaId) || ids(decision.closes_questions).some((questionId) => questions.includes(questionId));
    const decisions = logs.decision.items.filter(isDecisionOfIdea).map((decision) => decision.id);
    return { idea: ideaId, questions, decisions };
  };

  const specifications = logs.specification.items;
  const specificationNode = (specification: Item): BrainstormSpecificationNode => ({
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
