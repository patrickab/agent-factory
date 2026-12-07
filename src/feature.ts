/**
 * What a feature registers: its actions (`ActionSpec`), their handlers, its notices and its sentence of the `factory`
 * tool's description. One module per feature in `feature-<name>.ts`, listed by `features.ts`; `core.ts`, `notify.ts`
 * and `factory-tool.ts` read the list, so a new feature edits none of them.
 * - `handlers` is a getter: read on the first call, never on load (a handler module may import a module that imports
 *   the registry)
 * - An action without a view is never offered to an agent and prints as JSON
 * - `summary` is the one line of the tool's action list; `help` the full text of the help action and README reference
 * - A `setup` feature's actions are rare: the tool's description names them in one line
 * - `PARAM_DESCRIPTIONS` is the tool schema's one description of a key several actions share
 */
import { WAVE_TIERS } from "./settings.ts";
import { TASK_BODY_PROPERTIES, TASK_ROLES } from "./task-shape.ts";
import type { FactoryCard } from "./cards.ts";
import type { CallContext, Handler, Params } from "./core-shared.ts";
import type { Cause } from "./decisions.ts";
import type { Notice } from "./notify.ts";

export type Schema = Record<string, unknown>;

/** An action's one-line `summary` and its full `help`. */
export interface ActionText {
  summary: string;
  help: string;
}

/** `view` and `decides` are functions: the JSON of `ACTIONS` (CLI `--json`, pi-host) carries only the spec. */
export interface ActionSpec {
  summary: string;
  help?: string;
  params: { type: "object"; required: string[]; properties: Record<string, Schema> };
  mutates: boolean;
  view?: View;
  decides?: CauseReader;
}

export type Handlers = Readonly<Record<string, Handler>>;

export type View = (params: Params, result: never) => FactoryCard | FactoryCard[];

/** The cause an action settles, read before it runs (`decisions.ts`); null: this call is no decision. */
export type CauseReader = (params: Params, context: CallContext) => Promise<Cause | null>;

export interface Feature<A extends string = string> {
  /** One word; the key of the items `pendingNotices` hands to `notices`. */
  name: string;
  actions: { readonly [K in A]: ActionSpec };
  /** Typed loosely: a handler module's types reach `ActionName`. `features.test.ts` checks they match `actions`. */
  readonly handlers: Handlers;
  notices?: (items: readonly unknown[]) => Notice[];
  /** Its sentences of the `factory` tool's description. */
  toolBlurb?: string;
  /** Its actions are rare setup actions. */
  setup?: boolean;
}

/** `feature` as it is, its action names inferred for `ActionName`. */
export function feature<A extends string>(declared: Feature<A>): Feature<A> {
  return declared;
}

export function spec(text: string | ActionText, properties: Record<string, Schema>, required: string[], mutates: boolean, view?: View, decides?: CauseReader): ActionSpec {
  const described = typeof text === "string" ? { summary: text } : text;
  return { ...described, params: { type: "object", required, properties }, mutates, view, decides };
}

/** The tool schema's description of each param key two or more offered actions declare: true for every one of them. */
export const PARAM_DESCRIPTIONS: Readonly<Record<string, string>> = {
  repo: "A path inside the git repository the action works on or filters by. Default: the current directory where the action needs one",
  id: "The task, wave or scout the action names: its id or a unique prefix of it",
  tag: "A tag: segments of A-Z a-z 0-9 . _ @ + - joined by /. A tag holds the tags under it: a holds a/b, not ab. Sets a new task's or wave's tag, or filters by it",
  plan: "The plan's memory-store path, as plans.start answered",
  request: "The full, self-contained text: a task's for its agent, or a wave's for its reviewer",
  title: "A short title of the task or wave",
  text: "The text the action sends or writes",
  ids: "Ids the action works on",
  wave: "The wave id or a unique prefix of it",
  after: "What this waits for: wave tags or ids for a wave, keys of its wave for a task",
  origin: "A Pi session's id",
  name: "The name of the contract or plan",
  branch: "A git branch",
  thinking: "The thinking level: low, medium or high",
  tier: "The agent's model tier: mini for plain lookups or local edits, small when it needs judgement, big or huge for hard work; allowed tiers depend on the action",
  force: "Also drop commits its target branch lacks and uncommitted changes",
  tasks: "Wave tasks: key unique in the wave (A-Z a-z 0-9 . _ -), title, a body (request, or change with tests and contracts, facts), after: keys it waits for, model, role, files",
  goal: "An orchestrated wave's requirements and constraints, whole: no steps, order or split",
  goals: "goal ids a wave serves, or a plan file's whole goals",
  contracts: "Contracts of the plan: names for a wave (run/contract/<name>/ or run/contract/<name>.md), {name, fact?} for a task, fact = the path of one fact inside it",
  overrides: "Settings over the repository's stored ones",
};

export const REPO: Schema = { type: "string", description: "A path inside the git repository. Default: the current directory" };
export const ID: Schema = { type: "string", description: "The task id or a unique prefix of it" };
export const WAVE_ID: Schema = { type: "string", description: "The wave id or a unique prefix of it" };
/** The fields of a wave task besides its body, shared by `waves.start`/`waves.add` and the orchestrator's `add_task`. */
export const WAVE_TASK_FIELDS = {
  key: { type: "string", description: "Unique in the wave (A-Z a-z 0-9 . _ -)" },
  title: { type: "string", description: "A conventional commit title" },
  after: { type: "array", items: { type: "string" }, description: "Keys of the wave's tasks it waits for" },
  model: { type: "string", enum: [...WAVE_TIERS], description: "The tier its coder runs on, one of the wave's roles.coder (default its last): small for easy tasks" },
  role: { type: "string", enum: [...TASK_ROLES], description: "documenter for documentation, prompts, skills and pure writing; coder (default) for code" },
  files: {
    type: "array",
    items: { type: "string" },
    description: "Repository paths it changes, a directory ending in /. Refused: overlapping files with a task of the wave where neither waits for the other (after)",
  },
  replaces: { type: "string" },
} satisfies Record<string, Schema>;
/** One task of `waves.start` / `waves.add`. */
export const WAVE_TASK_ITEM: Schema = {
  type: "object",
  required: ["key", "title"],
  properties: {
    ...WAVE_TASK_FIELDS,
    ...TASK_BODY_PROPERTIES,
    files: {
      ...WAVE_TASK_FIELDS.files,
      description: `${WAVE_TASK_FIELDS.files.description}, or with a task of an open wave of the same target this wave is not ordered with`,
    },
    replaces: { ...WAVE_TASK_FIELDS.replaces, description: "waves.add only: the key of a task of the wave not done that this one takes the place of in every after; cancel that task next" },
  },
};
export const TAG: Schema = { type: "string", description: "A task tag: segments of A-Z a-z 0-9 . _ @ + - joined by /" };
export const TAG_FILTER: Schema = { type: "string", description: "Only the tasks whose tag is this one or lies under it (a holds a/b, not ab)" };
