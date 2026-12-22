/**
 * The extension every factory pi loads first. One pi serves any role: the role (`FACTORY_AGENT_ROLE`) and the other
 * agent values are read at each call (`agent-values.ts`), so a slot's host can switch its pi to the next assignment.
 *
 * - Activates the role's visible tools, hides every other declaration (`factory_visibility`'s `prepareLoadout`,
 *   re-run on every change of the active set, so a later extension's additions stay hidden) and refuses their calls
 * - Puts a host assignment's system prompt where `--append-system-prompt` puts it (pi's `addendum` section)
 * - Loads the factory extension of every role with the same `pi` (`registerVariants`): each tool name once, each
 *   module's handlers only for its roles; a role without an extension runs none, its factory tool calls are refused
 * - Records every failed tool call of any role in the plan's failure log (`tool-failures.ts`)
 * - Records the run facts only the agent's Pi knows, keyed by its session (`run-facts.ts`): its model's prices once per
 *   session and model, and each prune, fold and compaction of its context. A change's size after is the context of the
 *   first model response once the change applies (a fold with the next prompt); a change still waiting at shutdown has none
 */
import { calculateContextTokens, type ExtensionAPI, type ExtensionContext } from "@earendil-works/pi-coding-agent";
import { obj } from "@earendil-works/pi-schema";
import { AGENT_ROLES, AGENT_ROLE_ENV, type AgentRole, ROLES, type RoleRow, VISIBILITY_TOOL, visibleTools } from "../agents/agent-roles.ts";
import { sessionTask } from "../task/tasks.ts";
import { recordToolFailures } from "../stats/tool-failures.ts";
import { recordRunFact } from "../base/run-facts.ts";
import { agentValue, assignmentSystemPrompt } from "./agent-values.ts";
import { toolError } from "./tool.ts";

const EXTENSIONS = [...new Set(AGENT_ROLES.flatMap((role) => (ROLES[role] as RoleRow).extension ?? []))];

/** The current agent's role; undefined while a host's pi has no assignment. */
function assignedRole(): AgentRole | undefined {
  const role = agentValue(AGENT_ROLE_ENV);
  if (role === undefined) return undefined;
  if (!(AGENT_ROLES as readonly string[]).includes(role)) throw new Error(`${AGENT_ROLE_ENV} must name one of ${AGENT_ROLES.join(", ")}, got ${role}`);
  return role as AgentRole;
}

function currentRole(): AgentRole {
  const role = assignedRole();
  if (role === undefined) throw new Error(`${AGENT_ROLE_ENV} is not set: this pi runs no agent`);
  return role;
}

const CONTEXT_CHANGE_TOOLS = ["context_prune", "context_fold"];
const FOLD_TOOL = "context_fold";
const COMPACTION = "compaction";

type PendingContextChange = { at: string; session: string; tool: string; beforeTokens: number | null; isApplied: boolean };

/** Records the model's prices and the context's prunes, folds and compactions of every session this pi runs. */
function recordContextFacts(pi: ExtensionAPI): void {
  const pricedModels = new Set<string>();
  let pending: PendingContextChange[] = [];

  const recordChanges = async (changes: PendingContextChange[], afterTokens: number | null) => {
    for (const { isApplied: _isApplied, ...change } of changes) await recordRunFact({ fact: "context_change", ...change, afterTokens });
  };
  const recordPrices = async (ctx: ExtensionContext) => {
    const session = ctx.sessionManager.getSessionId();
    const model = ctx.model;
    const modelKey = `${session}/${model?.provider}/${model?.id}`;
    if (model === undefined || pricedModels.has(modelKey)) return;
    pricedModels.add(modelKey);
    const { input, output, cacheRead, cacheWrite } = model.cost;
    await recordRunFact({ fact: "prices", session, at: new Date().toISOString(), prices: { input, output, cacheRead, cacheWrite } });
  };
  const addPending = (ctx: ExtensionContext, tool: string, beforeTokens: number | null) => {
    pending.push({ at: new Date().toISOString(), session: ctx.sessionManager.getSessionId(), tool, beforeTokens, isApplied: tool !== FOLD_TOOL });
  };

  pi.on("tool_execution_end", (event, ctx) => {
    const isContextChanged = CONTEXT_CHANGE_TOOLS.includes(event.toolName) && !event.isError && event.result?.details?.ok === true;
    if (isContextChanged) addPending(ctx, event.toolName, ctx.getContextUsage()?.tokens ?? null);
  });
  pi.on("session_compact", (event, ctx) => addPending(ctx, COMPACTION, event.compactionEntry.tokensBefore));
  pi.on("agent_start", () => {
    for (const change of pending) change.isApplied = true;
  });
  pi.on("message_end", async (event, ctx) => {
    if (event.message.role !== "assistant") return;
    await recordPrices(ctx);
    // A failed response reports no usage: the size after waits for one that does
    const contextTokens = calculateContextTokens(event.message.usage);
    if (contextTokens === 0) return;
    const applied = pending.filter((change) => change.isApplied);
    pending = pending.filter((change) => !change.isApplied);
    await recordChanges(applied, contextTokens);
  });
  pi.on("session_shutdown", async () => {
    const unmeasured = pending;
    pending = [];
    await recordChanges(unmeasured, null);
  });
}

type ToolDefinition = Parameters<ExtensionAPI["registerTool"]>[0];
type Handler = (...args: unknown[]) => unknown;

/**
 * Loads each variant's registrations into `pi` so that every tool name is registered once.
 * - A call of a tool runs the variant `current()` names; a variant without that tool refuses the call
 * - A variant's event handlers run only while it is current
 * - A tool a variant registers after loading (at `session_start`) reaches `pi` as it is
 */
export function registerVariants<Variant extends string>(
  pi: ExtensionAPI,
  variants: readonly Variant[],
  current: () => Variant | undefined,
  load: (variant: Variant, variantPi: ExtensionAPI) => void,
): void {
  const toolsByName = new Map<string, Map<Variant, ToolDefinition>>();
  let isLoading = true;
  const variantApi = (variant: Variant): ExtensionAPI =>
    new Proxy(pi, {
      get(target, key) {
        if (key === "registerTool") {
          return (tool: ToolDefinition) => {
            if (!isLoading) return target.registerTool(tool);
            const byVariant = toolsByName.get(tool.name) ?? new Map<Variant, ToolDefinition>();
            toolsByName.set(tool.name, byVariant.set(variant, tool));
          };
        }
        if (key === "on") {
          return (event: string, handler: Handler) => (target.on as (event: string, handler: Handler) => void)(event, (...args) => (current() === variant ? handler(...args) : undefined));
        }
        const value = Reflect.get(target, key);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
  for (const variant of variants) load(variant, variantApi(variant));
  isLoading = false;
  for (const [name, byVariant] of toolsByName) {
    const [first] = byVariant.values();
    pi.registerTool({
      ...first,
      execute(...args: Parameters<ToolDefinition["execute"]>) {
        const variant = current();
        const tool = variant === undefined ? undefined : byVariant.get(variant);
        if (tool === undefined) return Promise.resolve(toolError(`${name} is not a tool of this agent`)) as never;
        return tool.execute(...args);
      },
    } as ToolDefinition);
  }
}

export default async function (pi: ExtensionAPI) {
  const visible = (role: AgentRole) => {
    const loaded = pi.getAllTools().map((tool) => tool.name).filter((name) => name !== VISIBILITY_TOOL);
    return visibleTools(role, loaded);
  };

  pi.registerTool({
    name: VISIBILITY_TOOL,
    label: "Factory visibility",
    description: "Not callable: hides the tools this factory role does not use.",
    parameters: obj({}),
    exposure: "model-only",
    prepareLoadout(loadout) {
      // Without an assignment no agent runs: nothing is shown.
      const role = assignedRole();
      const shown = role === undefined ? [] : visible(role);
      return { hiddenDeclarations: loadout.declared.map((tool) => tool.name).filter((name) => !shown.includes(name)) };
    },
    async execute() {
      return { content: [{ type: "text", text: `${VISIBILITY_TOOL} is not callable` }], details: {}, isError: true };
    },
  });
  pi.on("before_agent_start", (event) => {
    pi.setActiveTools([...visible(currentRole()), VISIBILITY_TOOL]);
    const systemPrompt = assignmentSystemPrompt();
    if (systemPrompt !== undefined) event.systemPromptOptions.appendSystemPrompt = systemPrompt;
  });
  pi.on("tool_call", (event) => {
    const role = currentRole();
    if (!visible(role).includes(event.toolName)) {
      return { block: true, reason: `${event.toolName} is not a tool of the factory role ${role}` };
    }
    // A range is the only read exemption of pi-rtk-optimizer's compaction; offset 1 is the file start.
    const isUnrangedRead = event.toolName === "read" && event.input.offset === undefined && event.input.limit === undefined;
    if (isUnrangedRead) event.input.offset = 1;
  });


  recordToolFailures(pi, async (ctx) => {
    const role = assignedRole();
    if (role === undefined) return null;
    // Without a plan value, a coder kind's plan is its task's
    const { planValue } = ROLES[role] as RoleRow;
    const plan = planValue === undefined ? (await sessionTask(ctx.sessionManager.getSessionId()))?.plan : agentValue(planValue);
    return { role, plan: plan || null };
  });
  recordContextFacts(pi);

  const extensions = new Map<string, (pi: ExtensionAPI) => unknown>();
  for (const path of EXTENSIONS) extensions.set(path, ((await import(path)) as { default: (pi: ExtensionAPI) => unknown }).default);
  registerVariants(
    pi,
    EXTENSIONS,
    () => {
      const role = assignedRole();
      return role === undefined ? undefined : (ROLES[role] as RoleRow).extension;
    },
    (path, extensionPi) => extensions.get(path)!(extensionPi),
  );
}
