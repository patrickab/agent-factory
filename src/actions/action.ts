/**
 * An action as one typed value: `action()` declares its JSON (summary, help, params, mutates, repair) beside its run,
 * view and cause reader, its params typed from the schema (`ParamsOf`); `namespace()` groups actions as listed by
 * `namespaces.ts`. Also the param schemas several actions share and the param helpers.
 * - `callAction` (`core.ts`) checks params against the schema once (`checkValue`); a run checks only what it cannot
 * - `run`, `view` and `decides` are functions: the JSON of an action (CLI `--json`, pi-host) carries only its spec
 * - Shared schemas are `as const`, so their literal types reach `ParamsOf`
 * - A `repo` param is a path inside the repository, relative to the caller's `cwd`; `primaryOf` is its primary checkout
 */
import { isAbsolute, resolve } from "node:path";
import { TASK_ROLES } from "../answers.ts";
import type { FactoryCard } from "../views/cards.ts";
import type { ActionName } from "../core.ts";
import type { Cause } from "../notify/decisions.ts";
import { primaryCheckout } from "../base/git.ts";
import type { RunnerEnv } from "../task/launch.ts";
import type { Notice } from "../notify/notify.ts";
import { runCommand } from "../base/run.ts";
import { WAVE_TIERS } from "../base/settings.ts";
import { TASK_BODY_PROPERTIES } from "../task/task-shape.ts";
import { isTaskTag } from "../task/tasks.ts";
import { FactoryError } from "../base/util.ts";

export type Schema = Record<string, unknown>;

/**
 * `cwd`: where relative `repo` params start. `signal`: aborts a `tasks.start` before its runner is spawned. `env`: the
 * environment of every runner the action starts. `origin`: the calling Pi session's id.
 */
export interface ActionContext {
  cwd: string | undefined;
  signal: AbortSignal | undefined;
  env: RunnerEnv | undefined;
  origin: string | undefined;
}

/** What an action's JSON holds. */
export interface ActionSpec {
  summary: string;
  help: string;
  params: { type: "object"; required: string[]; properties: Record<string, Schema> };
  mutates: boolean;
  /** A repair action: callable, but left out of the supervisor's `factory` tool (`offeredActions`). */
  repair?: true;
}

/** Methods, so an action of any params and result is an `AnyAction`. */
export interface Action<P, R> extends ActionSpec {
  run(params: P, context: ActionContext): Promise<R>;
  /** Without one, an action is never offered to an agent and prints as JSON. */
  view?(result: R, params: P): FactoryCard | FactoryCard[];
  /** The cause the call settles, read before it runs (`decisions.ts`); null: this call is no decision. */
  decides?(params: P, context: ActionContext): Promise<Cause | null>;
}

/** An action as the core and the `factory` tool call it: params checked by the schema, result plain JSON. */
export type AnyAction = Action<Record<string, unknown>, unknown>;

/** The value a param schema admits (contract action-module). */
type ValueOf<S> = S extends { enum: readonly (infer Member)[] }
  ? Member
  : S extends { type: "string" }
    ? string
    : S extends { type: "integer" | "number" }
      ? number
      : S extends { type: "boolean" }
        ? boolean
        : S extends { type: "array"; items: infer Item }
          ? ValueOf<Item>[]
          : S extends { type: "array" }
            ? unknown[]
            : S extends { type: "object"; properties: infer Properties }
              ? { [Key in keyof Properties]?: ValueOf<Properties[Key]> }
              : S extends { type: "object" }
                ? Record<string, unknown>
                : unknown;

/** The params `properties` admits: the keys in `Required` required, the others optional. */
export type ParamsOf<Properties, Required extends string = never> = {
  [Key in keyof Properties as Key extends Required ? Key : never]: ValueOf<Properties[Key]>;
} & {
  [Key in keyof Properties as Key extends Required ? never : Key]?: ValueOf<Properties[Key]>;
};

interface ActionDeclaration<Properties, Required extends string, R> {
  summary: string;
  help: string;
  params: Properties;
  /** The keys of `params` a call must give. */
  required?: readonly Required[];
  mutates: boolean;
  repair?: true;
  run: (params: ParamsOf<Properties, Required>, context: ActionContext) => Promise<R>;
  view?: (result: R, params: ParamsOf<Properties, Required>) => FactoryCard | FactoryCard[];
  decides?: (params: ParamsOf<Properties, Required>, context: ActionContext) => Promise<Cause | null>;
}

/** An action; its JSON keeps the key order clients print: summary, help, params, mutates, repair. */
export function action<const Properties extends Record<string, Schema>, R, const Required extends keyof Properties & string = never>(
  declared: ActionDeclaration<Properties, Required, R>,
): Action<ParamsOf<Properties, Required>, R> {
  const { summary, help, params, required = [], mutates, repair, run, view, decides } = declared;
  return {
    summary,
    help,
    params: { type: "object", required: [...required], properties: params },
    mutates,
    ...(repair === undefined ? {} : { repair }),
    run,
    view,
    decides,
  };
}

/** A namespace module's one value: its actions, its notices and its sentences of the `factory` tool's description. */
export interface Namespace<Actions extends Record<string, AnyAction>> {
  /** The key of the items `pendingNotices` hands to `notices`. */
  name: string;
  actions: Actions;
  notices?: (items: readonly unknown[]) => Notice[];
  toolBlurb?: string;
}

/** `declared` as it is, its action names and types inferred for `ActionName` and `ActionResult`. */
export function namespace<const Actions extends Record<string, AnyAction>>(declared: Namespace<Actions>): Namespace<Actions> {
  return declared;
}

// ---- shared param schemas ----

/** The tool schema's description of each param key two or more offered actions declare: true for every one of them. */
export const PARAM_DESCRIPTIONS: Readonly<Record<string, string>> = {
  repo: "A path inside the git repository the action works on or filters by. Default: the current directory where the action needs one",
  id: "The task, wave or scout the action names: its id or a unique prefix of it",
  tag: "A tag: segments of A-Z a-z 0-9 . _ @ + - joined by /. A tag holds the tags under it: a holds a/b, not ab. Sets a new task's or wave's tag, or filters by it",
  plan: "The plan's store: <repository's dir name>/<plan name>",
  request: "The full, self-contained text for a task's agent, or an extra instruction for a wave's reviewer",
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
  tasks: "Wave tasks: key unique in the wave (A-Z a-z 0-9 . _ -), title, a body (request, or change with tests and contracts), after: keys it waits for, model, role, files",
  goal: "An orchestrated wave's requirements and constraints, whole: no steps, order or split",
  specifications: "Ids of the plan's specifications a wave serves",
  contracts: "Contracts of the plan: names for a wave (run/contract/<name>/ or run/contract/<name>.md), {name, fact?} for a task, fact = the path of one fact inside it",
  overrides: "Settings over the repository's stored ones",
};

export const REPO = { type: "string", description: "A path inside the git repository. Default: the current directory" } as const;
export const ID = { type: "string", description: "The task id or a unique prefix of it" } as const;
export const WAVE_ID = { type: "string", description: "The wave id or a unique prefix of it" } as const;
/** The fields of a wave task besides its body, shared by `waves.start` and `waves.add`. */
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
    replaces: { ...WAVE_TASK_FIELDS.replaces, description: "waves.add only: the key of a task of the wave not done that this one takes the place of in every after; cancel that task next" },
  },
};
export const TAG = { type: "string", description: "A task tag: segments of A-Z a-z 0-9 . _ @ + - joined by /" } as const;
export const TAG_FILTER = { type: "string", description: "Only the tasks whose tag is this one or lies under it (a holds a/b, not ab)" } as const;

// ---- param helpers ----

export const WAIT_TIMEOUT_MS = { default: 600_000, minimum: 1_000, maximum: 3_600_000 };

/** The item whose id is `id` or starts with it; an empty id is `invalid`, none `not_found`, several `invalid`. */
export function byId<T>(items: readonly T[], idOf: (item: T) => string, id: unknown, noun: string): T {
  const wanted = nonEmpty(id)?.trim();
  if (wanted === undefined) throw new FactoryError("invalid", `the id of a ${noun} must not be empty`);
  const exact = items.find((item) => idOf(item) === wanted);
  if (exact !== undefined) return exact;
  const matches = items.filter((item) => idOf(item).startsWith(wanted));
  if (matches.length === 0) throw new FactoryError("not_found", `no ${noun} has an id starting with "${wanted}"`);
  if (matches.length > 1) throw new FactoryError("invalid", `"${wanted}" matches ${matches.length} ${noun}s (${matches.map(idOf).join(", ")}), give more of the id`);
  return matches[0];
}

export function nonEmpty(value: unknown): string | undefined {
  return typeof value !== "string" || value.trim() === "" ? undefined : value;
}

/** `repo` resolved against `cwd`; a relative one without `cwd` is `invalid`. */
export function repoPath(repo: string, cwd: string | undefined): string {
  if (isAbsolute(repo)) return repo;
  if (cwd === undefined) throw new FactoryError("invalid", `repo ${repo} must be an absolute path (the call has no cwd)`);
  return resolve(cwd, repo);
}

/** The primary checkout of the repository `repo` is in. */
export async function primaryOf(repo: string, cwd: string | undefined): Promise<string> {
  const path = repoPath(repo, cwd);
  try {
    return (await primaryCheckout(runCommand, path)).primary;
  } catch {
    throw new FactoryError("not_found", `${path} is not inside a git repository`);
  }
}

/** A tag param, `invalid` unless it is segments joined by `/` (`isTaskTag`). */
export function tagParam(name: ActionName, value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || !isTaskTag(value)) throw new FactoryError("invalid", `${name}: tag ${JSON.stringify(value)} is not segments of A-Z a-z 0-9 . _ @ + - joined by /`);
  return value;
}

/** An array param of non-empty strings, `invalid` otherwise. */
export function stringsParam(name: ActionName, key: string, value: unknown): string[] | undefined {
  if (value === undefined) return undefined;
  const strings = value as unknown[];
  if (strings.some((item) => nonEmpty(item) === undefined)) throw new FactoryError("invalid", `${name}: ${key} must hold non-empty strings`);
  return (strings as string[]).map((item) => item.trim());
}
