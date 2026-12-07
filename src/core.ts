/**
 * The factory core, the one module clients import: `ACTIONS` and `callAction`, plain JSON in and out. The actions
 * come from the features (`features.ts`); this module checks the params and runs the handler.
 * - Runners an action starts get the caller's `env` (default `process.env`): the host passes one without its secrets
 * - Imports resolve from the checkout's `node_modules`
 */
import { oneLine, type Handler, type Params } from "./core-shared.ts";
import type { ActionSpec, Feature } from "./feature.ts";
import { FEATURES } from "./features.ts";
import { checkValue } from "./settings.ts";
import { MemoryStoreError } from "memory-store";
import { errorText, FactoryError, isRecord, type FactoryErrorCode } from "./util.ts";

export { oneLine } from "./core-shared.ts";
export { FactoryError, type FactoryErrorCode, type FactoryErrorDetail } from "./util.ts";
export type { ActionSpec } from "./feature.ts";
export type { TaskActionName, TaskView, TimelineEntry, TimelineKind } from "./core-tasks.ts";
export { retitleSessionTask, sessionWave, waveTaskViews, type WaveActionName } from "./core-waves.ts";
export { pokeQueuedAfter, startQueuedWave, startWaveTasks, waveBranchName } from "./wave-start.ts";
export { noticeInputs, type OrchestratorView } from "./wave-views.ts";
export { type PlannerView } from "./plan-views.ts";

/** Every feature's actions (`features.ts`), in the features' order. Two features naming one action fail on load. */
export const ACTIONS = Object.freeze(
  FEATURES.reduce<Record<string, ActionSpec>>((actions, feature) => {
    for (const [name, spec] of Object.entries(feature.actions)) {
      if (Object.hasOwn(actions, name)) throw new Error(`two features register the action ${name}`);
      actions[name] = spec;
    }
    return actions;
  }, {}),
) as Readonly<Record<ActionName, ActionSpec>>;

/** The name of an action of a feature in `FEATURES`. */
export type ActionName = (typeof FEATURES)[number] extends infer F ? (F extends Feature<infer A> ? A : never) : never;

/**
 * `cwd`: where relative `repo` params start. `signal`: aborts a `tasks.start` before its runner is spawned. `env`: the
 * environment of every runner the action starts (default `process.env`). `origin`: the calling Pi session's id
 * (`tasks.start` and `waves.start` record it); the CLI and MCP give none.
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
function checkParams(name: ActionName, raw: unknown, cwd: string | undefined): Params {
  if (raw !== undefined && raw !== null && !isRecord(raw)) throw new FactoryError("invalid", `${name} needs its params as an object`);
  const { required, properties } = ACTIONS[name].params as ActionSpec["params"];
  const given: Params = { ...(raw ?? {}) };
  if (given.repo === undefined && required.includes("repo") && cwd !== undefined) given.repo = cwd;
  const params: Params = {};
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

let handlers: Record<ActionName, Handler> | undefined;

/**
 * Every action's handler, from the features. Assembled on the first call, not on load: a handler module may import a
 * module that imports this one, and may not have finished when this one runs.
 */
function handlersByName(): Record<ActionName, Handler> {
  handlers ??= Object.assign({}, ...FEATURES.map((feature) => feature.handlers)) as Record<ActionName, Handler>;
  return handlers;
}

const FACTORY_ERROR_CODES: readonly string[] = ["invalid", "not_found", "busy", "refused", "failed"] satisfies FactoryErrorCode[];

function isFactoryErrorCode(code: string): code is FactoryErrorCode {
  return FACTORY_ERROR_CODES.includes(code);
}

/** Runs the action `name` with `params` (`CallOptions`). Resolves with plain JSON, rejects with a `FactoryError`. */
export async function callAction(name: string, params: unknown, options: CallOptions = {}): Promise<unknown> {
  const { cwd, signal, env, origin } = options;
  if (!isActionName(name)) throw new FactoryError("invalid", `unknown action "${name}"`);
  const checked = checkParams(name, params, cwd);
  try {
    return await handlersByName()[name](checked, { cwd, signal, env, origin });
  } catch (error) {
    if (error instanceof FactoryError) throw error;
    if (error instanceof MemoryStoreError) throw new FactoryError(isFactoryErrorCode(error.code) ? error.code : "failed", error.message);
    throw new FactoryError("failed", oneLine(errorText(error)));
  }
}
