/**
 * The repository's chain: one store `<repo dir>/chain` of five Logs (idea, point, decision, plan, specification),
 * shared by every session of the repository, and the roles that see them.
 * The role tables live here, not in records.ts: they name this repository's Logs, and records.ts cannot import
 * this module without a cycle. Provides `openChain`, `findChain`, `chainStore`, the session marks `markChainSession`/`chainSession`; consumes records.ts's primitive.
 */
import { existsSync, readFileSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { basename, join } from "node:path";
import { choice, line, lines, Log, priority, record, refs, Role, schema, text, type Item, type RecordType } from "./records.ts";
import { memoryStoreRoot } from "./store.ts";
import { factoryHome } from "./settings.ts";
import { FactoryError, writeAtomic } from "./util.ts";

const ideaRecord = record("idea", {
  describe: "An idea for the repository, before it is worked out.",
  fields: {
    title: line({ describe: "the idea in one line" }),
    text: text({ describe: "what the idea is about" }),
    priority: priority({ describe: "ordering, higher first" }),
  },
});

const pointRecord = record("point", {
  describe: "An open question or concern raised by an idea, closed by a decision.",
  fields: {
    title: line({ describe: "the point in one line" }),
    text: text({ describe: "what must be settled" }),
    idea: refs(ideaRecord, { describe: "ids of the ideas the point belongs to" }),
    state: choice(["open", "closed"], { describe: "open until a decision closes it" }),
  },
});

const decisionRecord = record("decision", {
  describe: "A decision taken; it closes the points it settles.",
  fields: {
    title: line({ describe: "the decision in one line" }),
    text: text({ describe: "what was decided and why" }),
    closes_points: refs(pointRecord, { describe: "ids of the points this decision closes" }),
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
  describe: "A goal of a plan: what is today, what must hold, and its limits.",
  fields: {
    plan_name: line({ describe: "the plan the specification belongs to" }),
    title: line({ describe: "the goal in one line" }),
    today: lines({ describe: "how things are today" }),
    requirements: lines({ describe: "what must hold when done" }),
    constraints: lines({ describe: "limits the work must keep" }),
    priority: priority({ describe: "ordering, higher first" }),
  },
});

export const CHAIN_RECORDS = ["idea", "point", "decision", "plan", "specification"] as const;
export type ChainRecordName = (typeof CHAIN_RECORDS)[number];
export type ChainRoleName = "user" | "supervisor" | "planner";

type DecisionFields = typeof decisionRecord.fields;
type DecisionChanges = Partial<Omit<Item<DecisionFields>, "id" | "seq" | "at" | "by">>;

/** The decision log: checks its `closes_points` against the chain's points and closes the open ones. */
class DecisionLog extends Log<DecisionFields> {
  constructor(file: string, schemas: ConstructorParameters<typeof Log<DecisionFields>>[2], private readonly points: Log<typeof pointRecord.fields>) {
    super(decisionRecord, file, schemas);
  }

  override async add(data: DecisionChanges, by: string): Promise<Item<DecisionFields>> {
    await this.requireKnownPoints(data.closes_points);
    const decision = await super.add(data, by);
    await this.closePoints(decision.closes_points, by);
    return decision;
  }

  override async edit(id: string, changes: DecisionChanges, by: string, based_on_seq: number): Promise<Item<DecisionFields>> {
    await this.requireKnownPoints(changes.closes_points);
    const decision = await super.edit(id, changes, by, based_on_seq);
    if (changes.closes_points) await this.closePoints(changes.closes_points, by);
    return decision;
  }

  private async requireKnownPoints(pointIds: string[] | undefined): Promise<void> {
    if (!pointIds) return;
    const known = new Set((await this.points.state()).map((point) => point.id));
    const unknown = pointIds.find((pointId) => !known.has(pointId));
    if (unknown) throw new FactoryError("invalid", `decision closes_points names ${unknown}, which is no point of this chain`);
  }

  private async closePoints(pointIds: string[], by: string): Promise<void> {
    for (const pointId of pointIds) {
      const point = await this.points.get(pointId);
      if (point?.state === "open") await this.points.edit(pointId, { state: "closed" }, by, point.seq);
    }
  }
}

export type Chain = {
  repo: string;
  store: string;
  logs: {
    idea: Log<typeof ideaRecord.fields>;
    point: Log<typeof pointRecord.fields>;
    decision: Log<DecisionFields>;
    plan: Log<typeof planRecord.fields>;
    specification: Log<typeof specificationRecord.fields>;
  };
  /** The log of `name`, typed without its record's fields. */
  log(name: ChainRecordName): Log;
  role(name: ChainRoleName): Role;
};

const PLANNER_RECORDS: readonly ChainRecordName[] = ["decision", "specification"];

const USER_OPS: ("add" | "edit" | "purge")[] = ["add", "edit", "purge"];

/** One schema per role that sees the record, every field in the record's order. */
function roleSchemas(owner: RecordType) {
  const fields = Object.values(owner.fields);
  const schemas: Record<string, ReturnType<typeof schema>> = {
    supervisor: schema({ fields }),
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
  const point = new Log(pointRecord, fileOf("point"), roleSchemas(pointRecord));
  const logs: Chain["logs"] = {
    idea: new Log(ideaRecord, fileOf("idea"), roleSchemas(ideaRecord)),
    point,
    decision: new DecisionLog(fileOf("decision"), roleSchemas(decisionRecord), point),
    plan: new Log(planRecord, fileOf("plan"), roleSchemas(planRecord)),
    specification: new Log(specificationRecord, fileOf("specification"), roleSchemas(specificationRecord)),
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
