/**
 * Records: the owner's log primitive. A Log is an append-only `.jsonl` file of actions on items of one record; the
 * state is replayed from it (through a `<log>.state.json` cache) and every view, tool and prompt context is rendered
 * from that state through a Schema. A Role holds the logs one actor sees and generates its tools from them: one per
 * record and op (`tools`), or one bundled tool over all its records (`tool(name)`, e.g. the supervisor's `chain`).
 * Consumes `src/lock.ts` (`withLock`) and `src/util.ts` (`jsonLines`, `ifMissing`, `writeAtomic`, `FactoryError`).
 */
import { appendFile, readFile, unwatchFile, watchFile } from "node:fs";
import { promisify } from "node:util";
import { withLock } from "./lock.ts";
import { FactoryError, ifMissing, jsonLines, writeAtomic } from "./util.ts";

const readText = promisify(readFile);
const appendText = promisify(appendFile);
const LOCK_WAIT_MS = 30_000;
const WATCH_INTERVAL_MS = 100;

type FieldKind = "line" | "text" | "number" | "priority" | "refs" | "choice" | "lines";
type FieldOptions = { describe?: string; editable?: boolean; required?: boolean; nullable?: boolean };
/** The value type of a field, widened by null when its options say `nullable: true`. */
type Typed<Value, Options extends FieldOptions> = Options extends { nullable: true } ? Value | null : Value;

export type Field<Value = unknown> = {
  kind: FieldKind;
  name: string;
  describe: string;
  editable: boolean;
  required: boolean;
  nullable: boolean;
  options?: readonly string[];
  /** The value a missing field takes on add; undefined: no default, a missing value is refused. */
  initial: Value | undefined;
  check(value: unknown): Value;
};

function field<Value>(kind: FieldKind, initial: Value | undefined, isValid: (value: unknown) => boolean, options: FieldOptions, choices?: readonly string[]): Field<Value> {
  const nullable = options.nullable ?? false;
  return {
    kind,
    name: "",
    describe: options.describe ?? "",
    editable: options.editable ?? true,
    required: options.required ?? false,
    nullable,
    options: choices,
    initial: nullable ? (null as Value) : initial,
    check(value) {
      if (nullable && value === null) return value as Value;
      if (!isValid(value)) throw new FactoryError("invalid", `field ${this.name}: ${JSON.stringify(value)} is not a valid ${kind}`);
      return value as Value;
    },
  };
}

const isString = (value: unknown): boolean => typeof value === "string";
const isNumber = (value: unknown): boolean => typeof value === "number" && Number.isFinite(value);
const isLine = (value: unknown): boolean => isString(value) && !String(value).includes("\n");

export const line = <O extends FieldOptions>(options = {} as O): Field<Typed<string, O>> => field("line", "", isLine, options);
export const text = <O extends FieldOptions>(options = {} as O): Field<Typed<string, O>> => field("text", "", isString, options);
export const number = <O extends FieldOptions>(options = {} as O): Field<Typed<number, O>> => field<Typed<number, O>>("number", undefined, isNumber, options);
/** A list of one-line strings. */
export const lines = <O extends FieldOptions>(options = {} as O): Field<Typed<string[], O>> =>
  field<Typed<string[], O>>("lines", [], (value) => Array.isArray(value) && value.every(isLine), options);
/** A number used only for ordering (higher first), never shown; 0 is the lowest. */
export const priority = <O extends FieldOptions>(options = {} as O): Field<Typed<number, O>> => field("priority", 0, isNumber, options);
/** Ids of items of `target` (`<store>:<id>` for another store's item). */
export const refs = <O extends FieldOptions>(target: AnyRecord, options = {} as O): Field<Typed<string[], O>> => {
  const refField = field<Typed<string[], O>>("refs", [], (value) => Array.isArray(value) && value.every(isString), options);
  return { ...refField, describe: refField.describe || `ids of ${target.name} items` };
};
export function choice<const Options extends readonly string[], O extends FieldOptions = {}>(options: Options, fieldOptions = {} as O): Field<Typed<Options[number], O>> {
  if (options.length === 0) throw new FactoryError("invalid", "choice needs at least one option");
  return field<Typed<Options[number], O>>("choice", undefined, (value) => options.includes(value as string), fieldOptions, options);
}

type Fields = Record<string, Field>;
type Values<F extends Fields> = { [K in keyof F]: F[K] extends Field<infer Value> ? Value : never };
export type Item<F extends Fields = Fields> = { id: string; seq: number; at: string; by: string } & Values<F>;

export type RecordType<F extends Fields = Fields> = {
  name: string;
  describe: string;
  fields: F;
  /** Throws `invalid` on a missing, unknown or wrong value. */
  check(data: Record<string, unknown>): Values<F>;
};
type AnyRecord = RecordType<Fields>;

export function record<F extends Fields>(name: string, definition: { describe: string; fields: F }): RecordType<F> {
  const fields = Object.fromEntries(Object.entries(definition.fields).map(([fieldName, value]) => [fieldName, { ...value, name: fieldName }])) as F;
  return {
    name,
    describe: definition.describe,
    fields,
    check(data) {
      checkKnown(fields, data);
      for (const fieldName of Object.keys(fields)) {
        if (!(fieldName in data)) throw new FactoryError("invalid", `${name}: field ${fieldName} is missing`);
        fields[fieldName].check(data[fieldName]);
      }
      return data as Values<F>;
    },
  };
}

function checkKnown(fields: Fields, data: Record<string, unknown>): void {
  for (const [fieldName, value] of Object.entries(data)) {
    if (!(fieldName in fields)) throw new FactoryError("invalid", `unknown field ${fieldName}`);
    fields[fieldName].check(value);
  }
}

export type Op = "add" | "edit" | "remove" | "purge" | "event";
export type Action = { seq: number; at: string; by: string; op: Op; id?: string; based_on_seq?: number; data?: Record<string, unknown> };
export type SchemaOp = "add" | "edit" | "remove" | "purge" | "list";

export type Schema = {
  fields: Field[];
  ops: SchemaOp[];
  render(items: Item[]): string;
  diff(actions: Action[]): string;
  describe(): string;
};

type SchemaOptions = {
  fields: Field[];
  ops?: SchemaOp[];
  render?: (items: Item[]) => string;
  filter?: (item: Item) => boolean;
  limit?: number;
};

/** What one audience sees and may edit. The owning record is known once a Log binds the schema. */
export function schema(options: SchemaOptions): Schema & { bind(owner: AnyRecord): void } {
  let owner: AnyRecord | undefined;
  const visible = options.fields;
  const show = (value: unknown): string => (Array.isArray(value) ? value.join(", ") : String(value));
  const renderItem = (item: Item): string => {
    const hasTitle = owner !== undefined && "title" in owner.fields;
    const heading = hasTitle ? `## ${item.title as string} (${item.id}, seq ${item.seq})` : `## ${item.id} (seq ${item.seq})`;
    const body = visible.filter((shown) => shown.kind !== "priority" && shown.name !== "title").map((shown) => `- ${shown.name}: ${show(item[shown.name])}`);
    return [heading, ...body].join("\n");
  };
  const orderedForRender = (items: Item[]): Item[] => {
    const priorityField = visible.find((shown) => shown.kind === "priority");
    const passing = items.filter(options.filter ?? (() => true));
    // Array sort is stable, so equal priorities keep add order.
    const sorted = priorityField ? passing.toSorted((a, b) => (b[priorityField.name] as number) - (a[priorityField.name] as number)) : passing;
    return sorted.slice(0, options.limit ?? sorted.length);
  };
  const describeAction = (action: Action): string | undefined => {
    const visibleData = Object.entries(action.data ?? {}).filter(([fieldName]) => visible.some((shown) => shown.name === fieldName && shown.kind !== "priority"));
    const changes = visibleData.map(([fieldName, value]) => `${fieldName}: ${show(value)}`).join("; ");
    switch (action.op) {
      case "add": return `seq ${action.seq} add ${action.id} by ${action.by}: ${changes}`;
      case "edit": return visibleData.length > 0 ? `seq ${action.seq} edit ${action.id} by ${action.by}: ${changes}` : undefined;
      case "remove": return `seq ${action.seq} remove ${action.id} by ${action.by}`;
      case "purge": return `seq ${action.seq} purge ${action.id} by ${action.by}`;
      case "event": return `seq ${action.seq} event by ${action.by}: ${JSON.stringify(action.data)}`;
    }
  };
  return {
    fields: visible,
    ops: options.ops ?? ["add", "edit", "remove", "list"],
    bind(record) {
      owner = record;
    },
    render(items) {
      if (options.render) return options.render(items);
      return orderedForRender(items).map(renderItem).join("\n\n");
    },
    diff(actions) {
      return actions.map(describeAction).filter((entry) => entry !== undefined).join("\n");
    },
    describe() {
      const fieldLines = visible.map((shown) => `- ${shown.name}${shown.describe ? `: ${shown.describe}` : ""}`);
      return [owner?.describe ?? "", ...fieldLines].join("\n");
    },
  };
}

/** An edit refused because the item changed after its `based_on_seq`; `actions` are the item's lines since. */
export class StaleEdit extends FactoryError {
  readonly actions: Action[];
  constructor(id: string, actions: Action[]) {
    super("refused", `${id} changed after the edit's based_on_seq`);
    this.actions = actions;
  }
}

export type RecordTool = {
  name: string;
  label: string;
  description: string;
  parameters: { type: "object"; properties: Record<string, unknown>; required: string[] };
  execute(toolCallId: string, params: Record<string, unknown>): Promise<ToolAnswer>;
};
type ToolAnswer = { content: { type: "text"; text: string }[]; details: undefined; isError?: true };
const textAnswer = (text: string): ToolAnswer => ({ content: [{ type: "text", text }], details: undefined });
const errorAnswer = (text: string): ToolAnswer => ({ ...textAnswer(text), isError: true });

const OP_NEEDS: Record<SchemaOp, string> = {
  add: "add: data with the required fields",
  edit: "edit: id, based_on_seq (the item's seq you last saw) and data with the fields to change",
  remove: "remove: id",
  purge: "purge: id",
  list: "list: nothing",
};

type Cache = { seq: number; items: Item[] };

const OP_TEXT: Record<SchemaOp, string> = {
  add: "Add an item.",
  edit: "Change fields of an item; pass the seq you last saw as based_on_seq, a newer change refuses the edit.",
  remove: "Hide an item, its history stays.",
  purge: "Delete an item and its whole history.",
  list: "List the items.",
};

const JSON_TYPE: Record<FieldKind, string> = { line: "string", text: "string", choice: "string", number: "number", priority: "number", refs: "array", lines: "array" };

function jsonParameter(described: Field): Record<string, unknown> {
  const type = JSON_TYPE[described.kind];
  const parameter: Record<string, unknown> = { type: described.nullable ? [type, "null"] : type, description: described.describe };
  if (type === "array") parameter.items = { type: "string" };
  if (described.options) parameter.enum = described.nullable ? [...described.options, null] : described.options;
  return parameter;
}

const isRefusedWhenMissing = (defined: Field): boolean => !defined.nullable && (defined.required || defined.initial === undefined);

const LOCAL_QUEUES = new Map<string, Promise<unknown>>();

const idNumber = (id: string | undefined): number => Number(id?.slice(id.lastIndexOf("-") + 1) ?? 0) || 0;

export class Log<F extends Fields = Fields> {
  readonly record: RecordType<F>;
  readonly file: string;
  private readonly schemas: Record<string, Schema>;
  private readonly lockPath: string;
  private readonly cachePath: string;

  constructor(owner: RecordType<F>, file: string, schemas: Record<string, ReturnType<typeof schema>>) {
    if (!file.endsWith(".jsonl")) throw new FactoryError("invalid", `log file ${file} must end in .jsonl`);
    for (const [schemaName, bound] of Object.entries(schemas)) {
      const isOwnField = (shown: Field): boolean => owner.fields[shown.name] === shown;
      if (!bound.fields.every(isOwnField)) throw new FactoryError("invalid", `schema ${schemaName} names a field that is not of ${owner.name}`);
      const unaddable = bound.ops.includes("add") ? Object.values(owner.fields).find((defined) => isRefusedWhenMissing(defined) && !(defined.editable && bound.fields.includes(defined))) : undefined;
      if (unaddable) throw new FactoryError("invalid", `schema ${schemaName} offers add but cannot expose required field ${unaddable.name}`);
      bound.bind(owner);
    }
    const base = file.slice(0, -".jsonl".length);
    this.record = owner;
    this.file = file;
    this.schemas = schemas;
    this.lockPath = `${base}.lock`;
    this.cachePath = `${base}.state.json`;
  }

  async add(data: Partial<Values<F>>, by: string): Promise<Item<F>> {
    const filled = this.withDefaults(data as Record<string, unknown>);
    this.record.check(filled);
    const action = await this.append((seq, nextId) => ({ op: "add", id: `${this.record.name}-${nextId}`, data: filled, seq, by }));
    return (await this.get(action.id as string)) as Item<F>;
  }

  async edit(id: string, changes: Partial<Values<F>>, by: string, based_on_seq: number): Promise<Item<F>> {
    if (Object.keys(changes).length === 0) throw new FactoryError("invalid", `edit of ${id} changes no field`);
    checkKnown(this.record.fields, changes as Record<string, unknown>);
    await this.locked(async () => {
      const actions = await this.readActions();
      const item = replay({ seq: 0, items: [] }, actions).items.find((live) => live.id === id);
      if (!item) throw new FactoryError("not_found", `no item ${id} in ${this.file}`);
      if (item.seq > based_on_seq) throw new StaleEdit(id, actions.filter((action) => action.id === id && action.seq > based_on_seq));
      await this.appendLocked(actions, (seq) => ({ op: "edit", id, based_on_seq, data: changes as Record<string, unknown>, seq, by }));
    });
    return (await this.get(id)) as Item<F>;
  }

  async remove(id: string, by: string): Promise<void> {
    await this.locked(async () => {
      const actions = await this.readActions();
      if (!replay({ seq: 0, items: [] }, actions).items.some((live) => live.id === id)) throw new FactoryError("not_found", `no item ${id} in ${this.file}`);
      await this.appendLocked(actions, (seq) => ({ op: "remove", id, seq, by }));
    });
  }

  /** Deletes the item entirely: the file is rewritten without its lines, one id-only purge line keeps seq and ids unique. */
  async purge(id: string, by: string): Promise<void> {
    await this.locked(async () => {
      const actions = await this.readActions();
      if (!actions.some((action) => action.id === id && action.op === "add")) throw new FactoryError("not_found", `no item ${id} in ${this.file}`);
      const kept = actions.filter((action) => action.id !== id);
      const purgeLine: Action = { seq: lastSeq(actions) + 1, at: new Date().toISOString(), by, op: "purge", id };
      const remaining = [...kept, purgeLine];
      await writeAtomic(this.file, remaining.map((action) => `${JSON.stringify(action)}\n`).join(""));
      await writeAtomic(this.cachePath, JSON.stringify(replay({ seq: 0, items: [] }, remaining)));
    });
  }

  /** Something that happened and forms no state, e.g. a notice. */
  async event(data: Record<string, unknown>, by: string): Promise<Action> {
    return this.append((seq) => ({ op: "event", data, seq, by }));
  }

  async state(): Promise<Item<F>[]> {
    const cache = await this.loadCache();
    const newer = (await this.readActions()).filter((action) => action.seq > cache.seq);
    const current = replay(cache, newer);
    if (newer.length > 0) await this.writeBackCache(current);
    return current.items as Item<F>[];
  }

  async get(id: string): Promise<Item<F> | undefined> {
    return (await this.state()).find((item) => item.id === id);
  }

  async query(filter: (item: Item<F>) => boolean): Promise<Item<F>[]> {
    return (await this.state()).filter(filter);
  }

  async since(seq: number): Promise<Action[]> {
    return (await this.readActions()).filter((action) => action.seq > seq);
  }

  async render(schemaName: string): Promise<string> {
    return this.schema(schemaName).render(await this.state());
  }

  async diff(schemaName: string, seq: number): Promise<string> {
    return this.schema(schemaName).diff(await this.since(seq));
  }

  describe(schemaName: string): string {
    return this.schema(schemaName).describe();
  }

  /** Calls `callback` with the new actions whenever the file grows; returns the function that stops watching. */
  watch(callback: (actions: Action[]) => void): () => void {
    let seen = this.since(0).then(lastSeq);
    const onChange = (): void => {
      seen = seen.then(async (seenSeq) => {
        const actions = await this.since(seenSeq);
        if (actions.length > 0) callback(actions);
        return Math.max(seenSeq, lastSeq(actions));
      });
    };
    watchFile(this.file, { interval: WATCH_INTERVAL_MS }, onChange);
    return () => unwatchFile(this.file, onChange);
  }

  /** Runs one write op as a generated tool takes it; answers the item after add and edit, null after remove and purge. */
  async perform(schemaName: string, op: Exclude<SchemaOp, "list">, params: Record<string, unknown>, by: string): Promise<Item<F> | null> {
    const shown = this.schema(schemaName);
    if (!shown.ops.includes(op)) throw new FactoryError("invalid", `schema ${schemaName} does not offer ${op}`);
    const { id, based_on_seq, ...fields } = params as { id: string; based_on_seq: number } & Record<string, unknown>;
    const allowed = shown.fields.filter((visible) => visible.editable).map((visible) => visible.name);
    const refused = Object.keys(fields).find((name) => !allowed.includes(name));
    if (refused) throw new FactoryError("invalid", `field ${refused} is not editable in schema ${schemaName}`);
    switch (op) {
      case "add": return this.add(fields as Partial<Values<F>>, by);
      case "edit":
        try {
          return await this.edit(id, fields as Partial<Values<F>>, by, based_on_seq);
        } catch (error) {
          if (!(error instanceof StaleEdit)) throw error;
          throw new FactoryError("refused", `${id} changed meanwhile, nothing changed:\n${shown.diff(error.actions)}`);
        }
      case "remove": await this.remove(id, by); return null;
      case "purge": await this.purge(id, by); return null;
    }
  }

  tools(schemaName: string, by: string): RecordTool[] {
    const shown = this.schema(schemaName);
    const editable = shown.fields.filter((visible) => visible.editable);
    const properties = Object.fromEntries(editable.map((visible) => [visible.name, jsonParameter(visible)]));
    const idParameter = { id: { type: "string", description: `id of a ${this.record.name} item` } };
    const parametersOf: Record<SchemaOp, RecordTool["parameters"]> = {
      add: { type: "object", properties, required: editable.filter(isRefusedWhenMissing).map((visible) => visible.name) },
      edit: { type: "object", properties: { ...idParameter, based_on_seq: { type: "number", description: "the item's seq you last saw" }, ...properties }, required: ["id", "based_on_seq"] },
      remove: { type: "object", properties: idParameter, required: ["id"] },
      purge: { type: "object", properties: idParameter, required: ["id"] },
      list: { type: "object", properties: {}, required: [] },
    };
    const log = this;
    return shown.ops.map((op) => ({
      name: `${this.record.name}_${op}`,
      label: `${this.record.name} ${op}`,
      description: [OP_TEXT[op], this.record.describe, shown.describe()].join("\n"),
      parameters: parametersOf[op],
      execute: (_toolCallId, params) => log.answer(schemaName, op, params, by),
    }));
  }

  /** Runs one op as a tool call: the rendered list or item, `removed <id>` / `purged <id>`, or the error's message. */
  async answer(schemaName: string, op: SchemaOp, params: Record<string, unknown>, by: string): Promise<ToolAnswer> {
    try {
      if (op === "list") return textAnswer(await this.render(schemaName));
      const item = await this.perform(schemaName, op, params, by);
      return textAnswer(item ? this.schema(schemaName).render([item]) : `${op === "remove" ? "removed" : "purged"} ${params.id}`);
    } catch (error) {
      return errorAnswer((error as Error).message);
    }
  }

  /**
   * Runs `act` under the log's lock file, queued behind this process's other holders: `withLock` alone lets two
   * holders of one process race, since a waiter may take a lock file for stale in the instant its holder replaces it.
   */
  private locked<T>(act: () => Promise<T>): Promise<T> {
    const previous = LOCAL_QUEUES.get(this.lockPath) ?? Promise.resolve();
    const run = previous.then(() => withLock(this.lockPath, `log ${this.file} is busy`, LOCK_WAIT_MS, act));
    LOCAL_QUEUES.set(this.lockPath, run.catch(() => undefined));
    return run;
  }

  schema(schemaName: string): Schema {
    const found = this.schemas[schemaName];
    if (!found) throw new FactoryError("invalid", `log ${this.file} has no schema ${schemaName}`);
    return found;
  }

  private withDefaults(data: Record<string, unknown>): Record<string, unknown> {
    const filled = { ...data };
    for (const [fieldName, defined] of Object.entries(this.record.fields)) {
      if (fieldName in filled) continue;
      if (isRefusedWhenMissing(defined)) throw new FactoryError("invalid", `${this.record.name}: field ${fieldName} is required`);
      filled[fieldName] = defined.initial;
    }
    return filled;
  }

  private async readActions(): Promise<Action[]> {
    return jsonLines<Action>(await ifMissing(readText(this.file, "utf8"), ""));
  }

  private async loadCache(): Promise<Cache> {
    const cacheText = await ifMissing(readText(this.cachePath, "utf8"), "");
    return cacheText ? (JSON.parse(cacheText) as Cache) : { seq: 0, items: [] };
  }

  /** Only over an older cache: a read that started before a purge must not write the purged item back. */
  private async writeBackCache(current: Cache): Promise<void> {
    await this.locked(async () => {
      if ((await this.loadCache()).seq < current.seq) await writeAtomic(this.cachePath, JSON.stringify(current));
    });
  }

  private async append(build: (seq: number, nextId: number) => Omit<Action, "at">): Promise<Action> {
    return this.locked(async () => this.appendLocked(await this.readActions(), build));
  }

  /** Holding the lock: seq and the next id number come from the lines read under it. */
  private async appendLocked(actions: Action[], build: (seq: number, nextId: number) => Omit<Action, "at">): Promise<Action> {
    const nextId = Math.max(0, ...actions.map((action) => idNumber(action.id))) + 1;
    const built = build(lastSeq(actions) + 1, nextId);
    const action: Action = { seq: built.seq, at: new Date().toISOString(), by: built.by, op: built.op, id: built.id, based_on_seq: built.based_on_seq, data: built.data };
    const fileText = await ifMissing(readText(this.file, "utf8"), "");
    const isTorn = fileText.length > 0 && !fileText.endsWith("\n");
    await appendText(this.file, `${isTorn ? "\n" : ""}${JSON.stringify(action)}\n`);
    return action;
  }
}

const lastSeq = (actions: Action[]): number => actions.at(-1)?.seq ?? 0;

/** The state after `actions`, applied in order over `cache`. */
function replay(cache: Cache, actions: Action[]): Cache {
  const items = new Map(cache.items.map((item) => [item.id, item]));
  for (const action of actions) {
    const stamp = { seq: action.seq, at: action.at, by: action.by };
    const id = action.id as string;
    const existing = items.get(id);
    if (action.op === "add") items.set(id, { ...action.data, id, ...stamp } as Item);
    if (action.op === "edit" && existing) items.set(id, { ...existing, ...action.data, ...stamp });
    if (action.op === "remove" || action.op === "purge") items.delete(id);
  }
  return { seq: Math.max(cache.seq, lastSeq(actions)), items: [...items.values()] };
}

export class Role {
  readonly name: string;
  readonly table: ReadonlyArray<[Log, string]>;

  constructor(name: string, table: ReadonlyArray<[Log, string]>) {
    this.name = name;
    this.table = table;
  }

  tools(): RecordTool[] {
    return this.table.flatMap(([log, schemaName]) => log.tools(schemaName, this.name));
  }

  /** One tool over every log of the table: `record` and `op` pick the log and op, `id`, `based_on_seq` and `data` feed it. */
  tool(name: string): RecordTool {
    const byRecord = new Map(this.table.map(([log, schemaName]) => [log.record.name, { log, shown: log.schema(schemaName), schemaName }]));
    const ops = [...new Set([...byRecord.values()].flatMap(({ shown }) => shown.ops))];
    const describeField = (shown: Field): string => {
      const marks = [shown.editable ? "editable" : "", shown.kind === "priority" ? "ordering, higher first" : ""].filter(Boolean).join(", ");
      return `  - ${shown.name}${marks ? ` (${marks})` : ""}${shown.describe ? `: ${shown.describe}` : ""}`;
    };
    const recordLines = [...byRecord.entries()].flatMap(([recordName, { log, shown }]) => [
      `- ${recordName}: ${log.record.describe} Ops: ${shown.ops.join(", ")}.`,
      ...shown.fields.map(describeField),
    ]);
    const description = [
      `Act on a record: pass record and op; id, based_on_seq and data as the op needs.`,
      "Records:",
      ...recordLines,
      "Per op:",
      ...ops.map((op) => `- ${OP_NEEDS[op]}`),
    ].join("\n");
    const role = this;
    return {
      name,
      label: name,
      description,
      parameters: {
        type: "object",
        properties: {
          record: { type: "string", enum: [...byRecord.keys()] },
          op: { type: "string", enum: ops },
          id: { type: "string" },
          based_on_seq: { type: "number" },
          data: { type: "object", description: "field values" },
        },
        required: ["record", "op"],
      },
      async execute(_toolCallId, params) {
        const target = byRecord.get(params.record as string);
        if (!target) return errorAnswer(`unknown record ${params.record}; records: ${[...byRecord.keys()].join(", ")}`);
        const op = params.op as SchemaOp;
        if (!target.shown.ops.includes(op)) return errorAnswer(`record ${params.record} does not offer op ${op}; offered: ${target.shown.ops.join(", ")}`);
        const needsId = op === "edit" || op === "remove" || op === "purge";
        if (needsId && typeof params.id !== "string") return errorAnswer(`${op} of ${params.record} needs id`);
        if (op === "edit" && typeof params.based_on_seq !== "number") return errorAnswer(`edit of ${params.record} needs based_on_seq`);
        const data = params.data ?? {};
        const isObject = typeof data === "object" && data !== null && !Array.isArray(data);
        if (!isObject) return errorAnswer(`data of ${params.record} ${op} must be an object of field values`);
        return target.log.answer(target.schemaName, op, { ...data, id: params.id, based_on_seq: params.based_on_seq }, role.name);
      },
    };
  }

  /** Per log the diff since `since` (0 when absent), and the seq each log was read at for the next call. */
  async context(since: ReadonlyMap<Log, number>): Promise<{ text: string; seqs: Map<Log, number> }> {
    const seqs = new Map<Log, number>();
    const parts: string[] = [];
    for (const [log, schemaName] of this.table) {
      const seenSeq = since.get(log) ?? 0;
      const actions = await log.since(seenSeq);
      seqs.set(log, Math.max(seenSeq, lastSeq(actions)));
      const diff = log.schema(schemaName).diff(actions);
      if (diff) parts.push(`# ${log.record.name}\n${diff}`);
    }
    return { text: parts.join("\n\n"), seqs };
  }
}
