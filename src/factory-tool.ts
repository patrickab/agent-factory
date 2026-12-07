/**
 * The `factory` tool as every harness offers it (`pi/tool.ts`, `mcp.ts`): name, description, schema and answer,
 * built from `ACTIONS`, so the harnesses cannot drift apart.
 * - Description and schema are functions of the actions offered: the caller's role declares them (`agentActions`)
 * - `actionView` never throws: the agent must not retry what already happened
 * - A decision's cause is read before the action runs; a log that fails never fails the answer
 */
import { agentError } from "./agent-view.ts";
import { present, type FactoryCard } from "./cards.ts";
import { ACTIONS, callAction, FactoryError, type ActionName, type CallOptions } from "./core.ts";
import type { Params } from "./core-shared.ts";
import { roleTools, type ToolRole } from "./context-launcher.ts";
import { appendDecision, type Cause } from "./decisions.ts";
import { PARAM_DESCRIPTIONS, type ActionSpec, type View } from "./feature.ts";
import { FEATURES } from "./features.ts";
import { errorText, isRecord, short } from "./util.ts";

type Schema = Record<string, unknown>;

export const FACTORY_TOOL_NAME = "factory";

/** The actions of `setup` features: named in one line, still callable. */
const SETUP_ACTIONS = new Set(FEATURES.flatMap((feature) => (feature.setup ? Object.keys(feature.actions) : [])));

const setupLine = (setupActions: readonly string[]) => `Setup actions (see help): ${setupActions.join(", ")}.`;

/** The opening sentence, the blurb of each feature offering an action (features' order), the setup line, how answers work. */
export function factoryToolDescription(actions: readonly ActionName[]): string {
  const offered = new Set<string>(actions);
  const offeringFeatures = FEATURES.filter((feature) => Object.keys(feature.actions).some((name) => offered.has(name)));
  const setupActions = actions.filter((name) => SETUP_ACTIONS.has(name));
  return [
    "Run coding work in the background: a task codes in its own git worktree of a repository with a committed factory.yaml, passes its gates and merges into its target.",
    ...offeringFeatures.flatMap((feature) => feature.toolBlurb ?? []),
    ...(setupActions.length > 0 ? [setupLine(setupActions)] : []),
    'Answers are short text: an id (8 chars are enough), the state, what matters in it, and "next:" with the actions valid now.',
    "Every answer and notice also carries a card for the user, never in your context; an action that settles a question, rejection or block is recorded as a decision on its own: pass nothing for it.",
  ].join(" ");
}

/** The action `name` with its view and cause reader; undefined for a name that is none. */
const actionOf = (name: string): ActionSpec | undefined => (Object.hasOwn(ACTIONS, name) ? ACTIONS[name as ActionName] : undefined);

/** Whether an agent may call `name`: it has a view. */
export function hasView(name: string): boolean {
  return actionOf(name)?.view !== undefined;
}

/** The actions `role` may call: its declared list; "every-action" = every action with a view, in ACTIONS order. */
export function agentActions(role: ToolRole): ActionName[] {
  const { actions } = roleTools(role);
  if (actions !== "every-action") return [...actions];
  return (Object.keys(ACTIONS) as ActionName[]).filter(hasView);
}

const withoutDescription = ({ description: _description, ...shape }: Schema): Schema => shape;

/**
 * `action` and every param key of `actions` once, described by `PARAM_DESCRIPTIONS` else its first action. Keys whose
 * shapes differ become `anyOf` the distinct shapes, so every action's arguments pass; the core checks each call exactly.
 */
export function factoryToolParameters(actions: readonly ActionName[]): { type: "object"; required: ["action"]; properties: Record<string, Schema> } {
  const regularActions = actions.filter((name) => !SETUP_ACTIONS.has(name));
  const setupActions = actions.filter((name) => SETUP_ACTIONS.has(name));
  const actionLines = regularActions.map((name) => `${name}: ${ACTIONS[name].summary}`);
  if (setupActions.length > 0) actionLines.push(setupLine(setupActions));
  const properties: Record<string, Schema> = {
    action: { type: "string", enum: [...actions], description: actionLines.join("\n") },
  };
  const declarations = new Map<string, Schema[]>();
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

/**
 * Runs one `factory` tool call: `result` the full view, `card` and `text` its view (`actionView`). An action the agent
 * is not offered (a timeline, one its role does not declare) is as unknown as a made-up one.
 */
export async function callFactoryTool(params: unknown, role: ToolRole, options: CallOptions): Promise<{ text: string; result: unknown; card: FactoryCard }> {
  const { action, ...rest } = isRecord(params) ? params : {};
  const name = String(action);
  if (!(agentActions(role) as string[]).includes(name)) throw new FactoryError("invalid", `unknown action "${name}"`);
  const cause = await causeOf(name, rest, options);
  const result = await callAction(name, rest, options);
  const { card, text } = actionView(name, rest, result, cause);
  if (cause !== null && options.origin !== undefined) {
    await appendDecision(options.origin, card).catch(() => undefined);
  }
  return { text, result, card };
}

/** The cause `name` settles (its `decides`), read before it runs; null when it is no decision. */
async function causeOf(name: string, params: Params, options: CallOptions): Promise<Cause | null> {
  const decides = actionOf(name)?.decides;
  if (decides === undefined) return null;
  try {
    return await decides(params, { cwd: options.cwd, signal: options.signal, env: options.env, origin: options.origin });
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
    const built = (ACTIONS[name as ActionName].view as View)((params ?? {}) as Params, result as never);
    if (cause === null) return built;
    const [first, ...more] = [built].flat();
    const { answers: _answers, ...rest } = first;
    return [{ ...rest, kind: "decision", ...(cause.answers === undefined ? {} : { answers: cause.answers }) }, ...more];
  }, failed, name.startsWith("repos."), sent);
}

/** A failed tool call as the agent's one line (`agentError`); an error that is not a `FactoryError` is `failed`. */
export function factoryToolError(error: unknown): string {
  if (error instanceof FactoryError) return agentError({ code: error.code, message: error.message, detail: error.detail });
  return agentError({ code: "failed", message: errorText(error) });
}
