/**
 * The `factory` tool as Pi offers it: description, schema and answer, built from `ACTIONS`.
 * - Core side: only the CLI child (`cli.ts`) and the core's own stages load it; the plugin (`src/pi/`) reads the
 *   description and schema from `factory --tool-spec` and imports no core module
 * - Description and schema are functions of the actions offered: the caller's role declares them (`agentActions`),
 *   the supervisor's without the repair actions (`offeredActions`); those stay callable, reached by `help` and the CLI
 * - The orchestrator acts on its own wave only: its wave is set whatever it passed, a task named by its key or id in it, and a decision
 *   it settles is recorded under the wave's declaring session, as if that session took it; a message it sends a task
 *   is from the orchestrator, every other caller's from the supervisor
 * - `actionView` never throws: the agent must not retry what already happened
 * - A decision's cause is read before the action runs; a log that fails never fails the answer
 */
import { PARAM_DESCRIPTIONS, type AnyAction, type JsonSchema } from "./action.ts";
import { present } from "../views/cards.ts";
import type { FactoryCard } from "../base/card.ts";
import { ROLES, roleTools, SUPERVISOR_TOOLS, type AgentRole, type ToolRole } from "../agents/agent-roles.ts";
import { appendDecision, type Cause } from "../notify/decisions.ts";
import { ACTIONS, callAction, NAMESPACES, type ActionName, type CallOptions } from "./namespaces.ts";
import { findWave } from "../wave/wave-store.ts";
import { FactoryError, isRecord, short } from "../base/util.ts";

/** The opening sentence, the blurb of each namespace offering an action (namespaces' order), how answers work. */
export function factoryToolDescription(actions: readonly ActionName[]): string {
  const offered = new Set<string>(actions);
  const offeringNamespaces = NAMESPACES.filter((namespace) => Object.keys(namespace.actions).some((name) => offered.has(name)));
  return [
    "Run coding work in the background: a task codes in its own git worktree of a repository with a committed factory.yaml, passes its gates and merges into its target.",
    ...offeringNamespaces.flatMap((namespace) => namespace.toolBlurb ?? []),
    'Answers are short text: an id (8 chars are enough), the state, what matters in it, and "next:" with the actions valid now.',
    "Every answer and notice also carries a card for the user, never in your context; an action that settles a question, rejection or block is recorded as a decision on its own: pass nothing for it.",
  ].join(" ");
}

/** The action `name` with its view and cause reader; undefined for a name that is none. */
const actionOf = (name: string): AnyAction | undefined => (Object.hasOwn(ACTIONS, name) ? ACTIONS[name as ActionName] : undefined);

/** Whether an agent may call `name`: it has a view. */
export function hasView(name: string): boolean {
  return actionOf(name)?.view !== undefined;
}

/** Every action a role declares (`ROLES`, `SUPERVISOR_TOOLS`): plain strings there, checked against `ActionName` by `agentActions`. */
type DeclaredActionName = (typeof ROLES)[AgentRole]["tools"]["actions"][number] | (typeof SUPERVISOR_TOOLS)["actions"][number];

/** The actions `role` may call: its declared list. A declared name that is no action fails the type check here. */
export function agentActions(role: ToolRole): ActionName[] {
  const declared: readonly ActionName[] = roleTools(role).actions as readonly DeclaredActionName[];
  return [...declared];
}

/** The actions the `factory` tool offers `role`: its callable ones, the supervisor's but the repair actions. */
export function offeredActions(role: ToolRole): ActionName[] {
  if (role !== "supervisor") return agentActions(role);
  return agentActions(role).filter((name) => ACTIONS[name].repair !== true);
}

const withoutDescription = ({ description: _description, ...shape }: JsonSchema): JsonSchema => shape;

/**
 * `action` and every param key of `actions` once, described by `PARAM_DESCRIPTIONS` else its first action. Keys whose
 * shapes differ become `anyOf` the distinct shapes, so every action's arguments pass; the core checks each call exactly.
 */
export function factoryToolParameters(actions: readonly ActionName[]): { type: "object"; required: ["action"]; properties: Record<string, JsonSchema> } {
  const actionLines = actions.map((name) => `${name}: ${ACTIONS[name].summary}`);
  const properties: Record<string, JsonSchema> = {
    action: { type: "string", enum: [...actions], description: actionLines.join("\n") },
  };
  const declarations = new Map<string, JsonSchema[]>();
  for (const name of actions) {
    for (const [key, schema] of Object.entries(ACTIONS[name].params.properties)) {
      declarations.set(key, [...(declarations.get(key) ?? []), schema]);
    }
  }
  for (const [key, schemas] of declarations) {
    const distinctShapes = [...new Map(schemas.map((schema) => [JSON.stringify(withoutDescription(schema)), withoutDescription(schema)])).values()];
    const shape = distinctShapes.length === 1 ? distinctShapes[0] : { anyOf: distinctShapes };
    const description = PARAM_DESCRIPTIONS[key] ?? schemas[0].description;
    properties[key] = description === undefined ? shape : { ...shape, description };
  }
  return { type: "object", required: ["action"], properties };
}

/** `wave`: the orchestrator's own wave, required for its calls. */
export type ToolCallOptions = CallOptions & { wave?: string };

/**
 * Runs one `factory` tool call: `result` the full view, `card` and `text` its view (`actionView`). An action the agent
 * is not offered (a timeline, one its role does not declare) is as unknown as a made-up one.
 */
export async function callFactoryTool(params: unknown, role: ToolRole, options: ToolCallOptions): Promise<{ text: string; result: unknown; card: FactoryCard }> {
  const { action, ...passed } = isRecord(params) ? params : {};
  const name = String(action);
  if (!(agentActions(role) as string[]).includes(name)) throw new FactoryError("invalid", `unknown action "${name}"`);
  const { rest, callOptions } = role === "orchestrator" ? await onOwnWave(name, passed, options) : { rest: passed, callOptions: options };
  const cause = await causeOf(name, rest, callOptions);
  const result = await callAction(name, rest, callOptions);
  const { card, text } = actionView(name, rest, result, cause);
  if (cause !== null && callOptions.origin !== undefined) {
    await appendDecision(callOptions.origin, card).catch(() => undefined);
  }
  return { text, result, card };
}

/**
 * An orchestrator's call on its own wave (`waves.add`'s `id`, else `wave` where the action declares it, with the task
 * `id` it passed: a key or id in that wave), taken as its declaring session.
 */
async function onOwnWave(name: string, params: Record<string, unknown>, options: ToolCallOptions): Promise<{ rest: Record<string, unknown>; callOptions: CallOptions }> {
  const { wave } = options;
  if (wave === undefined) throw new FactoryError("refused", "an orchestrator's call needs its wave");
  const { id, wave: _wave, ...named } = params;
  const declared = ACTIONS[name as ActionName].params.properties;
  const taskInWave = Object.hasOwn(declared, "id") && id !== undefined ? { id } : {};
  const ownWave = name === "waves.add" ? { id: wave } : Object.hasOwn(declared, "wave") ? { wave, ...taskInWave } : {};
  const rest = { ...named, ...ownWave };
  const { origin } = (await findWave(wave)).declaration;
  return { rest, callOptions: { cwd: options.cwd, signal: options.signal, env: options.env, origin: origin ?? undefined, sender: "orchestrator" } };
}

/** The cause `name` settles (its `decides`), read before it runs; null when it is no decision. */
async function causeOf(name: string, params: Record<string, unknown>, options: CallOptions): Promise<Cause | null> {
  const decides = actionOf(name)?.decides;
  if (decides === undefined) return null;
  try {
    return await decides(params, { cwd: options.cwd, signal: options.signal, env: options.env, origin: options.origin, sender: options.sender ?? "supervisor" });
  } catch {
    return {};
  }
}

/**
 * The card of `name`'s result from its view, and the agent's text of it; with a cause (`decisions.ts`) the
 * card is a decision, answering the notice key the cause names. A view that fails is a receipt, never a failure.
 */
export function actionView(name: string, params: unknown, result: unknown, cause: Cause | null = null): { card: FactoryCard; text: string } {
  // The id of what it made or touched (`{wave}`, `{task}`, a task view, `{removed}`): the agent looks it up instead.
  const answer = isRecord(result) ? result : {};
  const made = [answer.wave, answer.task, answer].map((inner) => (isRecord(inner) ? inner.id : undefined)).find((id) => typeof id === "string") ?? answer.removed;
  const failed = `${name} done${typeof made === "string" ? ` (${short(made)})` : ""}; its answer could not be shown, do not repeat it: look with tasks.get, waves.get or the lists`;
  const sent = isRecord(params) ? [params.request, params.text].filter((value) => typeof value === "string") : [];
  return present(() => {
    const view = actionOf(name)?.view;
    if (view === undefined) throw new Error(`${name} has no view`);
    const built = view(result, isRecord(params) ? params : {});
    if (cause === null) return built;
    const [first, ...more] = [built].flat();
    const { answers: _answers, ...rest } = first;
    return [{ ...rest, kind: "decision", ...(cause.answers === undefined ? {} : { answers: cause.answers }) }, ...more];
  }, failed, name.startsWith("repos."), sent);
}
