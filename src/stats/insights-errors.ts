/**
 * The `insights` answer's failure sections (contract insights-sections): failed tool calls per tool from the
 * tool-failure logs, and the error log of the provider events in scope. Pure: the shell reads and scopes the inputs.
 * Trap: one provider incident records several events (contract run-facts), so incidents are counted by `stop_reason`
 * and `slow_response` events only, never by summing kinds.
 */
import { MODEL_ROLES, TASK_ROLES, type AgentType, type ErrorLog, type ProviderEventKind, type ToolFailures } from "../answers.ts";
import type { RunFacts } from "../base/run-facts.ts";
import type { InsightWave } from "./insights.ts";
import type { ToolFailure } from "./tool-failures.ts";

const AGENT_TYPES: ReadonlySet<string> = new Set<string>([...MODEL_ROLES, ...TASK_ROLES]);
const INCIDENT_KINDS: ReadonlySet<ProviderEventKind> = new Set<ProviderEventKind>(["stop_reason", "slow_response"]);
const UNKNOWN_PROVIDER = "unknown";

function isAgentType(role: string): role is AgentType {
  return AGENT_TYPES.has(role);
}

/** Failed calls per tool split by role, most failures first; null: no log covers the scope. */
export function failuresOf(failures: readonly ToolFailure[] | null): ToolFailures[] | null {
  if (failures === null) return null;
  const byTool = new Map<string, ToolFailures>();
  for (const failure of failures) {
    if (!isAgentType(failure.role)) continue;
    const tool = byTool.get(failure.tool) ?? { tool: failure.tool, failures: 0, byRole: {} };
    tool.failures += 1;
    tool.byRole[failure.role] = (tool.byRole[failure.role] ?? 0) + 1;
    byTool.set(failure.tool, tool);
  }
  return [...byTool.values()].sort((a, b) => b.failures - a.failures);
}

/** The scope's provider events, oldest first, with counts; null when no scope wave is covered. Scope all lists every event. */
export function errorsOf(waves: readonly InsightWave[], facts: RunFacts, scope: "all" | "wave"): ErrorLog | null {
  const scopeWaves = new Set(waves.map((wave) => wave.id));
  const isScopeCovered = facts.coveredWaves.some((wave) => scopeWaves.has(wave));
  if (!isScopeCovered) return null;
  const events = scope === "all" ? facts.providerEvents : facts.providerEvents.filter((event) => event.wave !== null && scopeWaves.has(event.wave));
  const rows = [...events]
    .sort((a, b) => a.at.localeCompare(b.at))
    .map(({ at, agent, role, wave, model, provider, kind, message, latencyMs }) => ({ at, agent, role, wave, model, provider, kind, message, latencyMs }));
  const log: ErrorLog = { rows, byKind: {}, incidents: 0, byProvider: {} };
  for (const row of rows) {
    log.byKind[row.kind] = (log.byKind[row.kind] ?? 0) + 1;
    if (!INCIDENT_KINDS.has(row.kind)) continue;
    log.incidents += 1;
    const provider = row.provider ?? UNKNOWN_PROVIDER;
    log.byProvider[provider] = (log.byProvider[provider] ?? 0) + 1;
  }
  return log;
}
