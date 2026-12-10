/**
 * The factory core, the one module clients import: `ACTIONS` and `callAction`, plain JSON in and out. The actions
 * come from the namespace modules (`namespaces.ts`); this module checks the params once and runs the action.
 * - Runners an action starts get the caller's `env` (default `process.env`): the host passes one without its secrets
 * - Imports resolve from the checkout's `node_modules`
 */
import type { AnyAction, Namespace } from "./actions/action.ts";
import { NAMESPACES } from "./actions/namespaces.ts";
import { checkValue } from "./base/settings.ts";
import { MemoryStoreError } from "memory-store";
import { errorText, FactoryError, isRecord, oneLine, type FactoryErrorCode } from "./base/util.ts";

export { FactoryError, type FactoryErrorCode, type FactoryErrorDetail } from "./base/util.ts";
export type { ActionSpec } from "./actions/action.ts";
export type { TaskActionName, TaskView, TimelineEntry, TimelineKind } from "./task/task-views.ts";
export type { OrchestratorView } from "./answers.ts";

type ActionsOf<Item> = Item extends Namespace<infer Actions> ? Actions : never;
type NamespaceActions = ActionsOf<(typeof NAMESPACES)[number]>;

/** The name of an action of a namespace in `NAMESPACES`. */
export type ActionName = NamespaceActions extends infer Actions ? (Actions extends unknown ? keyof Actions & string : never) : never;

type ActionNamed<N extends ActionName> = NamespaceActions extends infer Actions ? (Actions extends Record<N, infer Named> ? Named : never) : never;

/** What the action `N` answers. */
export type ActionResult<N extends ActionName> = Awaited<ReturnType<ActionNamed<N>["run"]>>;

/** Every namespace's actions, in the namespaces' order. Two namespaces naming one action fail on load. */
export const ACTIONS = Object.freeze(
  NAMESPACES.reduce<Record<string, AnyAction>>((actions, { actions: declared }) => {
    for (const [name, declaredAction] of Object.entries<AnyAction>(declared)) {
      if (Object.hasOwn(actions, name)) throw new Error(`two namespaces register the action ${name}`);
      actions[name] = declaredAction;
    }
    return actions;
  }, {}),
) as Readonly<Record<ActionName, AnyAction>>;

/**
 * `cwd`: where relative `repo` params start. `signal`: aborts a `tasks.start` before its runner is spawned. `env`: the
 * environment of every runner the action starts (default `process.env`). `origin`: the calling Pi session's id
 * (`tasks.start` and `waves.start` record it); the CLI gives none.
 */
export interface CallOptions {
  cwd?: string;
  signal?: AbortSignal;
  env?: Record<string, string>;
  origin?: string;
}

function isActionName(name: string): name is ActionName {
  return Object.hasOwn(ACTIONS, name);
}

/** The params checked against the action's schema: required keys and the default `repo`, each value by `checkValue`; unknown keys dropped. */
function checkParams(name: ActionName, raw: unknown, cwd: string | undefined): Record<string, unknown> {
  if (raw !== undefined && raw !== null && !isRecord(raw)) throw new FactoryError("invalid", `${name} needs its params as an object`);
  const { required, properties } = ACTIONS[name].params;
  const given: Record<string, unknown> = { ...(raw ?? {}) };
  if (given.repo === undefined && required.includes("repo") && cwd !== undefined) given.repo = cwd;
  const params: Record<string, unknown> = {};
  for (const [key, schema] of Object.entries(properties)) {
    const value = given[key];
    if (value === undefined || value === null) {
      if (required.includes(key)) throw new FactoryError("invalid", `${name} needs ${key}`);
      continue;
    }
    params[key] = checkValue(schema, value, `${name}: ${key}`);
  }
  return params;
}

const FACTORY_ERROR_CODES: readonly string[] = ["invalid", "not_found", "busy", "refused", "failed"] satisfies FactoryErrorCode[];

function isFactoryErrorCode(code: string): code is FactoryErrorCode {
  return FACTORY_ERROR_CODES.includes(code);
}

/** Runs the action `name` with `params` (`CallOptions`). Resolves with plain JSON, rejects with a `FactoryError`. */
export async function callAction<N extends ActionName>(name: N, params?: unknown, options?: CallOptions): Promise<ActionResult<N>>;
export async function callAction(name: string, params?: unknown, options?: CallOptions): Promise<unknown>;
export async function callAction(name: string, params: unknown, options: CallOptions = {}): Promise<unknown> {
  const { cwd, signal, env, origin } = options;
  if (!isActionName(name)) throw new FactoryError("invalid", `unknown action "${name}"`);
  const checked = checkParams(name, params, cwd);
  try {
    return await ACTIONS[name].run(checked, { cwd, signal, env, origin });
  } catch (error) {
    if (error instanceof FactoryError) throw error;
    if (error instanceof MemoryStoreError) throw new FactoryError(isFactoryErrorCode(error.code) ? error.code : "failed", error.message);
    throw new FactoryError("failed", oneLine(errorText(error)));
  }
}
