/**
 * The repository's brainstorm: one store `<repo dir>/brainstorm` of seven Logs (idea, question, decision, plan, specification,
 * point, feedback), shared by every session of the repository, and the roles that see them. A plan's open points and the
 * agents' feedback come back from its plan stores as `point` and `feedback` records whose `from` is the plan record.
 * The role tables live here, not in memory-store's log: they name this repository's Logs, which the package cannot know
 * `from` is the only link: every `from` id is checked to name a live record when written; a question is answered
 * while a live decision's `from` names it (`brainstorm-graph.ts` derives it), so nothing is kept in step by hand.
 * Provides `openBrainstorm`, `findBrainstorm`, `lookBrainstorm`, `itemsByPriority`, `brainstormStore`, the session marks `markBrainstormSession`/`brainstormSession`, the check of a task's `from` ids `fromParam`; consumes memory-store's log primitive.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { basename, join } from "node:path";
import { choice, line, lines, Log, number, priority, record, Role, schema, text, type Field, type Item, type RecordType } from "memory-store";
import { BRAINSTORM_RECORDS, type BrainstormLog, type BrainstormLook, type BrainstormRecordName, FEEDBACK_KINDS } from "../answers.ts";
import { memoryStoreRoot } from "../base/store.ts";
import { factoryHome } from "../base/settings.ts";
import { FactoryError, writeAtomic } from "../base/util.ts";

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
  describe: "A question raised by an idea; it is answered while a live decision's from names it.",
  fields: {
    title: line({ describe: "the question in one line" }),
    text: text({ describe: "what must be settled" }),
    from: fromField(),
  },
});

const decisionRecord = record("decision", {
  describe: "A decision taken; it answers the questions its from names. A changed decision is an edit of it, with a reason.",
  fields: {
    title: line({ describe: "the decision in one line" }),
    text: text({ describe: "what was decided and why" }),
    priority: priority({ describe: "ordering, higher first" }),
    from: fromField(),
  },
});

const planRecord = record("plan", {
  describe: "A plan the specifications are sent to once approved.",
  fields: {
    plan_name: line({ describe: "the plan's name" }),
    approved: choice(["yes", "no"], { describe: "yes once the user approved the plan" }),
    architect: choice(["yes", "no"], { describe: "yes: the architect writes the contracts between the specifications before their waves start", initial: "no" }),
    factory_plans: lines({ describe: "factory plan stores the approval created for this plan; only the approval writes it", editable: false }),
    priority: priority({ describe: "ordering, higher first" }),
    from: fromField(),
  },
});

const specificationRecord = record("specification", {
  describe: "A goal of a plan: what is today, what must hold, and its limits; approving its plan declares its wave.",
  fields: {
    plan_name: line({ describe: "the plan the specification belongs to" }),
    title: line({ describe: "the goal in one line, a conventional commit title (feat: ..., fix: ...): its wave's title" }),
    repo: line({ describe: "absolute path of the repository its wave is built in; empty: this brainstorm's repository", initial: "" }),
    today: lines({ describe: "how things are today" }),
    requirements: lines({ describe: "what must hold when done" }),
    constraints: lines({ describe: "limits the work must keep" }),
    estimate: text({ describe: "the supervisor's estimate of the work, free text; empty: none given" }),
    priority: priority({ describe: "ordering, higher first" }),
    from: lines({
      describe: "ids of the ideas, questions, decisions, plans or specifications this record comes from; the specifications of the same plan named here are the ones it builds on: its wave waits for theirs",
    }),
  },
});

export const POINT_KINDS = ["minor", "handover", "risk", "contract_change"] as const;
export type PointKind = (typeof POINT_KINDS)[number];

const planFromField = () => lines({ describe: "the id of the plan record whose plan store it comes from" });

const pointRecord = record("point", {
  describe: "Something a reviewer or coder noted in a merged wave of a plan that no round acted on",
  fields: {
    key: line({ required: true, describe: "8 hex chars computed from the point's content" }),
    kind: choice(POINT_KINDS),
    state: choice(["open", "closed", "dropped"]),
    text: text(),
    file: line(),
    line: number(),
    waveId: line(),
    wave: line(),
    task: line(),
    why: text({ describe: "why the minors task left it" }),
    from: planFromField(),
  },
});

const feedbackRecord = record("feedback", {
  describe: "What cost an agent of a plan's wave runtime or context",
  fields: { kind: choice(FEEDBACK_KINDS), what: text({ required: true }), cost: text(), suggestion: text(), task: line(), wave: line(), from: planFromField() },
});

export type BrainstormRoleName = "user" | "supervisor";

type Fields = Record<string, Field>;
type Changes<F extends Fields> = Parameters<Log<F>["add"]>[0];

type LogOf = (name: BrainstormRecordName) => Log;

/** A log whose `from` ids must name live brainstorm items, checked before anything is written. */
class LinkedLog<F extends Fields> extends Log<F> {
  constructor(
    owner: RecordType<F>,
    file: string,
    schemas: ConstructorParameters<typeof Log<F>>[2],
    private readonly logOf: LogOf,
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
    const fromIds = (values as { from?: string[] }).from ?? [];
    for (const fromId of fromIds) await this.requireLiveItem(fromId);
  }

  private async requireLiveItem(id: string): Promise<void> {
    const recordName = id.slice(0, id.lastIndexOf("-"));
    const isBrainstormRecord = (BRAINSTORM_RECORDS as readonly string[]).includes(recordName);
    if (!isBrainstormRecord) throw new FactoryError("invalid", `${this.record.name} from names ${id}, which is no brainstorm record`);
    const known = (await this.logOf(recordName as BrainstormRecordName).state()).some((item) => item.id === id);
    if (!known) throw new FactoryError("invalid", `${this.record.name} from names ${id}, which is no ${recordName} of this brainstorm`);
  }
}

export type Brainstorm = {
  repo: string;
  store: string;
  logs: {
    idea: Log<typeof ideaRecord.fields>;
    question: Log<typeof questionRecord.fields>;
    decision: Log<typeof decisionRecord.fields>;
    plan: Log<typeof planRecord.fields>;
    specification: Log<typeof specificationRecord.fields>;
    point: Log<typeof pointRecord.fields>;
    feedback: Log<typeof feedbackRecord.fields>;
  };
  /** The log of `name`, typed without its record's fields. */
  log(name: BrainstormRecordName): Log;
  role(name: BrainstormRoleName): Role;
};

const SUPERVISOR_OPS: ("add" | "edit" | "list")[] = ["add", "edit", "list"];
const USER_OPS: ("add" | "edit" | "purge")[] = ["add", "edit", "purge"];

/** One schema per role that sees the record, every field in the record's order. */
function roleSchemas(owner: RecordType) {
  const fields = Object.values(owner.fields);
  return {
    supervisor: schema({ fields, ops: SUPERVISOR_OPS }),
    user: schema({ fields, ops: USER_OPS }),
  };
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
  const question = new LinkedLog(questionRecord, fileOf("question"), roleSchemas(questionRecord), logOf);
  const logs: Brainstorm["logs"] = {
    idea: new LinkedLog(ideaRecord, fileOf("idea"), roleSchemas(ideaRecord), logOf),
    question,
    decision: new LinkedLog(decisionRecord, fileOf("decision"), roleSchemas(decisionRecord), logOf),
    plan: new LinkedLog(planRecord, fileOf("plan"), roleSchemas(planRecord), logOf),
    specification: new LinkedLog(specificationRecord, fileOf("specification"), roleSchemas(specificationRecord), logOf),
    point: new LinkedLog(pointRecord, fileOf("point"), roleSchemas(pointRecord), logOf),
    feedback: new LinkedLog(feedbackRecord, fileOf("feedback"), roleSchemas(feedbackRecord), logOf),
  };
  const brainstorm: Brainstorm = {
    repo,
    store: brainstormStore(repo),
    logs,
    log: logOf,
    role(name) {
      return new Role(name, BRAINSTORM_RECORDS.map((recordName) => [brainstorm.log(recordName), name]));
    },
  };
  brainstorms.set(repo, brainstorm);
  return brainstorm;
}

/** The brainstorm of `repo` (its primary checkout), its store created when missing. */
export async function openBrainstorm(repo: string): Promise<Brainstorm> {
  await mkdir(runDirectory(repo), { recursive: true });
  return brainstormOf(repo);
}

/** The brainstorm of `repo`, or null when it has no brainstorm store. */
export function findBrainstorm(repo: string): Brainstorm | null {
  return existsSync(runDirectory(repo)) ? brainstormOf(repo) : null;
}

/** The brainstorm of `repo`; `not_found` when it has no brainstorm store. */
export function requireBrainstorm(repo: string): Brainstorm {
  const brainstorm = findBrainstorm(repo);
  if (brainstorm === null) throw new FactoryError("not_found", `${repo} has no brainstorm store`);
  return brainstorm;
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

/** `brainstorm.open`: `origin` marked a factory session of the brainstorm of `repo` (created when missing), with each log's last seq. */
export async function openBrainstormSession(origin: string, repo: string): Promise<BrainstormMark & { seqs: Record<BrainstormRecordName, number> }> {
  const { logs } = await lookBrainstorm(await openBrainstorm(repo));
  const mark = await markBrainstormSession(origin, repo);
  const seqs = Object.fromEntries(BRAINSTORM_RECORDS.map((name) => [name, logs[name].seq])) as Record<BrainstormRecordName, number>;
  return { ...mark, seqs };
}

/** The brainstorm `origin` opened, null for an ordinary session. */
export function brainstormSession(origin: string): BrainstormMark | null {
  const path = markPath(origin);
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(readFileSync(path, "utf8")) as BrainstormMark;
  } catch (error) {
    throw new FactoryError("invalid", `the brainstorm session mark ${path} is corrupt: ${(error as Error).message}`);
  }
}

/** The session that last opened the brainstorm of `repo` (the newest mark), null when none did. */
export function latestBrainstormSession(repo: string): string | null {
  const directory = join(factoryHome(), "brainstorm-sessions");
  if (!existsSync(directory)) return null;
  const openers = readdirSync(directory)
    .filter((file) => file.endsWith(".json"))
    .map((file) => ({ origin: decodeURIComponent(file.slice(0, -".json".length)), openedAtMs: statSync(join(directory, file)).mtimeMs }))
    .filter(({ origin }) => brainstormSession(origin)?.repo === repo);
  return openers.toSorted((first, second) => second.openedAtMs - first.openedAtMs)[0]?.origin ?? null;
}

/** The log's live items, highest priority first (stable, so equal priorities keep add order). */
export async function itemsByPriority<F extends Fields>(log: Log<F>): Promise<Item<F>[]> {
  const priorityField = Object.values(log.record.fields).find((field) => field.kind === "priority");
  const items = await log.state();
  if (!priorityField) return items;
  const priorityOf = (item: Item<F>) => item[priorityField.name] as number;
  return items.toSorted((first, second) => priorityOf(second) - priorityOf(first));
}

async function logView(log: Log): Promise<BrainstormLog> {
  return { seq: await log.lastSeq(), items: await itemsByPriority(log) };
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

/** The checked `from` ids: each a live idea or decision of the brainstorm the caller's session has open (else the task repo's); undefined when absent or empty. */
export async function fromParam(repo: string, value: string[] | undefined, origin: string | null): Promise<string[] | undefined> {
  if (value === undefined || value.length === 0) return undefined;
  if (value.some((id) => id === "")) throw new FactoryError("invalid", "from must be an array of non-empty strings");
  const brainstormRepo = (origin === null ? null : brainstormSession(origin)?.repo) ?? repo;
  const brainstorm = findBrainstorm(brainstormRepo);
  const known = new Set<string>();
  for (const name of ["idea", "decision"] as const) {
    for (const item of brainstorm === null ? [] : await brainstorm.logs[name].state()) known.add(item.id);
  }
  const unknown = value.filter((id) => !known.has(id));
  if (unknown.length > 0) throw new FactoryError("invalid", `from names no idea or decision of the brainstorm of ${brainstormRepo}: ${unknown.join(", ")}`);
  return value;
}
