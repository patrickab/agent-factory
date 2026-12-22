/**
 * The namespace modules (`action.ts`), one line each: settings, tasks, waves first, then the others sorted. Their
 * order is the order of the action list, of the `factory` tool's description and of the notices. Also the action
 * table built from them (`ACTIONS`) and `callAction`, which `core.ts` publishes: it checks the params once, with the
 * action's pi-schema validator compiled on its first call, and runs the action.
 * - A null param counts as absent; a required `repo` left out is the call's `cwd`; an unknown key is refused with the
 *   action's valid fields, so a caller corrects its call instead of guessing again
 * - Only this module and tests import an `actions-*.ts` module
 * - help and notices read the table and the namespaces' notices through what they are handed here, so no namespace imports this module
 * - Runners an action starts get the caller's `env` (default `process.env`): the host passes one without its secrets
 */
import { compile, type Validator } from "@earendil-works/pi-schema";
import { MemoryStoreError } from "memory-store";
import type { ActionSpec, AnyAction, Namespace } from "./action.ts";
import { BRAINSTORM } from "./actions-brainstorm.ts";
import { CONTEXTS } from "./actions-contexts.ts";
import { CONTRACTS } from "./actions-contracts.ts";
import { DECISIONS } from "./actions-decisions.ts";
import { GATES } from "./actions-gates.ts";
import { GRANTS } from "./actions-grants.ts";
import { helpNamespace } from "./actions-help.ts";
import { INSIGHTS } from "./actions-insights.ts";
import { MAP } from "./actions-map.ts";
import { noticesNamespace } from "./actions-notices.ts";
import { PLANS } from "./actions-plans.ts";
import { RELEASE } from "./actions-release.ts";
import { SCOUTS } from "./actions-scouts.ts";
import { SETTINGS } from "./actions-settings.ts";
import { TASKS } from "./actions-tasks.ts";
import { WAVES } from "./actions-waves.ts";
import { WORKSPACES } from "./actions-workspaces.ts";
import { checked, errorText, FactoryError, isRecord, oneLine, type FactoryErrorCode } from "../base/util.ts";
import type { LookedItems, Notice } from "../notify/notify.ts";
import type { MessageSender } from "../wave/wave-task-steps.ts";

export const NAMESPACES = [
  SETTINGS,
  TASKS,
  WAVES,
  BRAINSTORM,
  CONTEXTS,
  CONTRACTS,
  DECISIONS,
  GATES,
  GRANTS,
  helpNamespace((): Readonly<Record<string, ActionSpec>> => ACTIONS),
  INSIGHTS,
  MAP,
  noticesNamespace(namespaceNotices),
  PLANS,
  RELEASE,
  SCOUTS,
  WORKSPACES,
] as const;

/** The notices of each namespace's items in `looked` (by namespace name), in the namespaces' order. */
export function namespaceNotices(looked: LookedItems): Notice[] {
  const notices: Notice[] = [];
  for (const namespace of NAMESPACES) if (namespace.notices !== undefined) notices.push(...namespace.notices(looked[namespace.name] ?? []));
  return notices;
}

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
 * (`tasks.start` and `waves.start` record it); the CLI gives none. `sender`: who a message to a task is from, the
 * supervisor unless the orchestrator's `factory` tool calls.
 */
export interface CallOptions {
  cwd?: string;
  signal?: AbortSignal;
  env?: Record<string, string>;
  origin?: string;
  sender?: MessageSender;
}

function isActionName(name: string): name is ActionName {
  return Object.hasOwn(ACTIONS, name);
}

const validators = new Map<ActionName, Validator>();

/** The params with null keys dropped and the default `repo`, checked by the action's schema. */
function checkParams(name: ActionName, raw: unknown, cwd: string | undefined): Record<string, unknown> {
  if (raw !== undefined && raw !== null && !isRecord(raw)) throw new FactoryError("invalid", `${name} needs its params as an object`);
  const { params: schema } = ACTIONS[name];
  const given = Object.fromEntries(Object.entries(raw ?? {}).filter(([, value]) => value !== undefined && value !== null));
  const unknownKeys = Object.keys(given).filter((key) => !Object.hasOwn(schema.properties, key));
  if (unknownKeys.length > 0) {
    const validFields = Object.keys(schema.properties).join(", ") || "none";
    throw new FactoryError("invalid", `${name}: unknown field ${unknownKeys.join(", ")}; valid fields: ${validFields}`);
  }
  if (given.repo === undefined && schema.required?.includes("repo") && cwd !== undefined) given.repo = cwd;
  let validator = validators.get(name);
  if (validator === undefined) {
    validator = compile(schema);
    validators.set(name, validator);
  }
  return checked(validator, given, name) as Record<string, unknown>;
}

const FACTORY_ERROR_CODES: readonly string[] = ["invalid", "not_found", "busy", "refused", "failed"] satisfies FactoryErrorCode[];

function isFactoryErrorCode(code: string): code is FactoryErrorCode {
  return FACTORY_ERROR_CODES.includes(code);
}

/** Runs the action `name` with `params` (`CallOptions`). Resolves with plain JSON, rejects with a `FactoryError`. */
export async function callAction<N extends ActionName>(name: N, params?: unknown, options?: CallOptions): Promise<ActionResult<N>>;
export async function callAction(name: string, params?: unknown, options?: CallOptions): Promise<unknown>;
export async function callAction(name: string, params: unknown, options: CallOptions = {}): Promise<unknown> {
  const { cwd, signal, env, origin, sender = "supervisor" } = options;
  if (!isActionName(name)) throw new FactoryError("invalid", `unknown action "${name}"`);
  const checked = checkParams(name, params, cwd);
  try {
    return await ACTIONS[name].run(checked, { cwd, signal, env, origin, sender });
  } catch (error) {
    if (error instanceof FactoryError) throw error;
    if (error instanceof MemoryStoreError) throw new FactoryError(isFactoryErrorCode(error.code) ? error.code : "failed", error.message);
    throw new FactoryError("failed", oneLine(errorText(error)));
  }
}
