/**
 * The repository's brainstorm: one store `<repo dir>/brainstorm` of seven Logs (idea, question, decision, plan, specification,
 * point, feedback), shared by every session of the repository, and the roles that see them. A plan's open points and the
 * agents' feedback come back from its plan stores as `point` and `feedback` records whose `from` is the plan record.
 * The role tables live here, not in memory-store's log: they name this repository's Logs, which the package cannot know
 * `from` is the only link: every `from` id is checked to name a live record when written; a question is answered
 * while a live decision's `from` names it (`brainstorm-graph.ts` derives it), so nothing is kept in step by hand.
 * `sessions` names the factory sessions a record belongs to, set on add: the writing session's own, else the union of
 * its `from` records'; absent on records older than the field until a session's edit adopts them. No role's schema shows
 * or writes it.
 * Every field's description starts with its value format, so the role tools' help names it; a write whose field has the
 * wrong format is refused naming the field and one valid call, before memory-store's own check, which names neither.
 * Provides `openBrainstorm`, `findBrainstorm`, `lookBrainstorm`, `itemsByPriority`, `brainstormStore`, the session marks `markBrainstormSession`/`brainstormSession`, the check of a task's `from` ids `fromParam`, a record's owners `sessionsOf`; consumes memory-store's log primitive.
 */
import { existsSync, readFileSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { basename, join } from "node:path";
import { choice, line, lines, Log, number, priority, record, Role, schema, text, type Field, type Item, type RecordType } from "memory-store";
import { BRAINSTORM_RECORDS, type BrainstormLog, type BrainstormLook, type BrainstormRecordName, FEEDBACK_KINDS } from "../answers.ts";
import { memoryStoreRoot } from "../base/store.ts";
import { factoryHome } from "../base/settings.ts";
import { FactoryError, writeAtomic } from "../base/util.ts";

/** How a value of `field` is written, e.g. `an array of single-line strings`. */
function formatOf(field: Field): string {
  switch (field.kind) {
    case "line": return "a single-line string";
    case "text": return "a string, may span lines";
    case "number":
    case "priority": return "a number";
    case "choice": return `one of ${field.options!.map((option) => JSON.stringify(option)).join(", ")}`;
    case "lines": return "an array of single-line strings";
    case "boolean": return "true or false";
    case "json": return "any JSON value";
  }
}

/** A valid value of `field` in place of the refused `value`: a string sent for lines becomes its lines. */
function exampleOf(field: Field, value: unknown): unknown {
  switch (field.kind) {
    case "line": return "one line";
    case "text": return "some text";
    case "number":
    case "priority": return 1;
    case "choice": return field.options![0];
    case "lines": return typeof value === "string" ? value.split("\n").map((part) => part.trim()).filter((part) => part !== "") : ["first line", "second line"];
    case "boolean": return true;
    case "json": return null;
  }
}

function isValidValue(field: Field, value: unknown): boolean {
  try {
    field.check(value);
    return true;
  } catch {
    return false;
  }
}

/** A record whose every field's description starts with its value format. */
function formattedRecord<F extends Fields>(name: string, definition: { describe: string; fields: F }): RecordType<F> {
  const describedFields = Object.fromEntries(
    Object.entries(definition.fields).map(([fieldName, field]) => [fieldName, { ...field, describe: [formatOf(field), field.describe].filter((part) => part !== "").join(": ") }]),
  ) as F;
  return record(name, { describe: definition.describe, fields: describedFields });
}

/** Each record gets its own `from` field: `record()` names the field object it is given. */
const fromField = () => lines({ describe: "ids of the ideas, questions, decisions, plans or specifications this record comes from" });
const sessionsField = () => lines({ describe: "origins of the factory sessions the record belongs to; only their turn diffs show it", editable: false });

/** The sessions a record's values name; none for a record older than the field. */
export function sessionsOf(values: Record<string, unknown> | undefined): string[] {
  return (values?.sessions as string[] | undefined) ?? [];
}

const ideaRecord = formattedRecord("idea", {
  describe: "An idea for the repository, before it is worked out; it stays when questions are added to it.",
  fields: {
    title: line({ describe: "the idea in one line" }),
    text: text({ describe: "what the idea is about" }),
    priority: priority({ describe: "ordering, higher first" }),
    parked: choice(["yes", "no"], { describe: "yes while the owner has set the idea aside", initial: "no" }),
    from: fromField(),
    sessions: sessionsField(),
  },
});

const questionRecord = formattedRecord("question", {
  describe: "A question raised by an idea; it is answered while a live decision's from names it.",
  fields: {
    title: line({ describe: "the question in one line" }),
    text: text({ describe: "what must be settled" }),
    from: fromField(),
    sessions: sessionsField(),
  },
});

const decisionRecord = formattedRecord("decision", {
  describe: "A decision taken; it answers the questions its from names. A changed decision is an edit of it, with a reason.",
  fields: {
    title: line({ describe: "the decision in one line" }),
    text: text({ describe: "what was decided and why" }),
    priority: priority({ describe: "ordering, higher first" }),
    from: fromField(),
    sessions: sessionsField(),
  },
});

const planRecord = formattedRecord("plan", {
  describe: "A plan the specifications are sent to once approved.",
  fields: {
    plan_name: line({ describe: "the plan's name" }),
    approved: choice(["yes", "no"], { describe: "yes once the user approved the plan" }),
    architect: choice(["yes", "no"], { describe: "yes: the architect writes the contracts between the specifications before their waves start", initial: "no" }),
    factory_plans: lines({ describe: "factory plan stores the approval created for this plan; only the approval writes it", editable: false }),
    priority: priority({ describe: "ordering, higher first" }),
    from: fromField(),
    sessions: sessionsField(),
  },
});

const specificationRecord = formattedRecord("specification", {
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
    sessions: sessionsField(),
  },
});

export const POINT_KINDS = ["minor", "handover", "risk", "contract_change"] as const;
export type PointKind = (typeof POINT_KINDS)[number];

const planFromField = () => lines({ describe: "the id of the plan record whose plan store it comes from" });

const pointRecord = formattedRecord("point", {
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
    sessions: sessionsField(),
  },
});

const feedbackRecord = formattedRecord("feedback", {
  describe: "What cost an agent of a plan's wave runtime or context",
  fields: { kind: choice(FEEDBACK_KINDS), what: text({ required: true }), cost: text(), suggestion: text(), task: line(), wave: line(), from: planFromField(), sessions: sessionsField() },
});

export type BrainstormRoleName = "user" | "supervisor";

type Fields = Record<string, Field>;
type Changes<F extends Fields> = Parameters<Log<F>["add"]>[0];

type LogOf = (name: BrainstormRecordName) => Log;

/**
 * A log whose `from` ids must name live brainstorm items, checked before anything is written. An add is stamped with
 * its `sessions`: `[origin]` for the log of a session, else the sessions of the records its `from` names. A session's
 * edit of a record without `sessions` makes the session its owner.
 */
class LinkedLog<F extends Fields> extends Log<F> {
  constructor(
    owner: RecordType<F>,
    file: string,
    schemas: ConstructorParameters<typeof Log<F>>[2],
    private readonly logOf: LogOf,
    private readonly origin: string | null,
  ) {
    super(owner, file, schemas);
  }

  override async add(data: Changes<F>, by: string, reason?: string): Promise<Item<F>> {
    this.requireFormats(data, { op: "add" });
    const linkedItems = await this.requireLinkedItems(data);
    const sessions = this.origin === null ? [...new Set(linkedItems.flatMap(sessionsOf))] : [this.origin];
    return super.add({ ...data, sessions } as Changes<F>, by, reason);
  }

  override async edit(id: string, changes: Changes<F>, by: string, based_on_seq: number, reason?: string): Promise<Item<F>> {
    this.requireFormats(changes, { op: "edit", id, based_on_seq });
    await this.requireLinkedItems(changes);
    const isAdopted = this.origin !== null && sessionsOf(await this.get(id)).length === 0;
    const ownedChanges = isAdopted ? { ...changes, sessions: [this.origin] } : changes;
    return super.edit(id, ownedChanges as Changes<F>, by, based_on_seq, reason);
  }

  /** Refuses a value of the wrong format, naming its field and the call with every such value made valid; unknown fields are left to `Log`. */
  private requireFormats(values: Changes<F>, call: { op: "add" | "edit"; id?: string; based_on_seq?: number }): void {
    const fields: Fields = this.record.fields;
    const malformed = Object.entries(values as Record<string, unknown>).filter(([name, value]) => fields[name] !== undefined && !isValidValue(fields[name], value));
    if (malformed.length === 0) return;
    const validValues = Object.fromEntries(malformed.map(([name, value]) => [name, exampleOf(fields[name]!, value)]));
    const validCall = { record: this.record.name, ...call, data: { ...values, ...validValues } };
    const [name, value] = malformed[0]!;
    throw new FactoryError("invalid", `${this.record.name} field ${name} must be ${formatOf(fields[name]!)}, got ${JSON.stringify(value)}; a valid call: ${JSON.stringify(validCall)}`);
  }

  private async requireLinkedItems(values: Changes<F>): Promise<Item[]> {
    const fromIds = (values as { from?: string[] }).from ?? [];
    const linkedItems: Item[] = [];
    for (const fromId of fromIds) linkedItems.push(await this.requireLiveItem(fromId));
    return linkedItems;
  }

  private async requireLiveItem(id: string): Promise<Item> {
    const recordName = id.slice(0, id.lastIndexOf("-"));
    const isBrainstormRecord = (BRAINSTORM_RECORDS as readonly string[]).includes(recordName);
    if (!isBrainstormRecord) throw new FactoryError("invalid", `${this.record.name} from names ${id}, which is no brainstorm record`);
    const item = (await this.logOf(recordName as BrainstormRecordName).state()).find((live) => live.id === id);
    if (!item) throw new FactoryError("invalid", `${this.record.name} from names ${id}, which is no ${recordName} of this brainstorm`);
    return item;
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

/** One schema per role that sees the record, every field but `sessions` in the record's order. */
function roleSchemas(owner: RecordType) {
  const fields = Object.values(owner.fields).filter((field) => field !== owner.fields.sessions);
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

export function brainstormOf(repo: string, origin: string | null): Brainstorm {
  const key = JSON.stringify([repo, origin]);
  const known = brainstorms.get(key);
  if (known) return known;
  const fileOf = (name: BrainstormRecordName): string => join(runDirectory(repo), `${name}.jsonl`);
  // SAFETY: logOf callers use only the record-independent Log API, never record fields
  const logOf: LogOf = (name) => logs[name] as unknown as Log;
  const linkedLog = <F extends Fields>(owner: RecordType<F>) => new LinkedLog(owner, fileOf(owner.name as BrainstormRecordName), roleSchemas(owner), logOf, origin);
  const logs: Brainstorm["logs"] = {
    idea: linkedLog(ideaRecord),
    question: linkedLog(questionRecord),
    decision: linkedLog(decisionRecord),
    plan: linkedLog(planRecord),
    specification: linkedLog(specificationRecord),
    point: linkedLog(pointRecord),
    feedback: linkedLog(feedbackRecord),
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
  brainstorms.set(key, brainstorm);
  return brainstorm;
}

/** The brainstorm of `repo` (its primary checkout), its store created when missing; with `origin`, each add is stamped as that session's. */
export async function openBrainstorm(repo: string, origin?: string): Promise<Brainstorm> {
  await mkdir(runDirectory(repo), { recursive: true });
  return brainstormOf(repo, origin ?? null);
}

/** The brainstorm of `repo`, or null when it has no brainstorm store. */
export function findBrainstorm(repo: string): Brainstorm | null {
  return existsSync(runDirectory(repo)) ? brainstormOf(repo, null) : null;
}

/** The brainstorm of `repo`, its writes as `origin`'s like `openBrainstorm`'s; `not_found` when it has no brainstorm store. */
export function requireBrainstorm(repo: string, origin?: string): Brainstorm {
  if (findBrainstorm(repo) === null) throw new FactoryError("not_found", `${repo} has no brainstorm store`);
  return brainstormOf(repo, origin ?? null);
}

/** `seqs`: each log's last seq when the session opened the brainstorm; absent in marks written before it was stored. */
export type BrainstormMark = { repo: string; store: string; seqs?: Record<BrainstormRecordName, number> };

/** The mark of a factory session: keyed by origin, so it survives reloads and branches of the session. */
function markPath(origin: string): string {
  if (origin === "" || origin === "." || origin === "..") throw new FactoryError("invalid", `"${origin}" is no session id`);
  return join(factoryHome(), "brainstorm-sessions", `${encodeURIComponent(origin)}.json`);
}

/** Make `origin` a factory session of the brainstorm of `repo`, with each log's last seq as its baseline; a later call overwrites: a session works with the brainstorm it opened last. */
export async function markBrainstormSession(origin: string, repo: string): Promise<BrainstormMark & { seqs: Record<BrainstormRecordName, number> }> {
  const { logs } = await lookBrainstorm(await openBrainstorm(repo));
  const seqs = Object.fromEntries(BRAINSTORM_RECORDS.map((name) => [name, logs[name].seq])) as Record<BrainstormRecordName, number>;
  const mark = { repo, store: brainstormStore(repo), seqs };
  await writeAtomic(markPath(origin), JSON.stringify(mark));
  return mark;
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
