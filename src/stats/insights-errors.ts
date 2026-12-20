/**
 * The `insights` answer's failure sections (contract insights-sections): failed tool calls per tool from the
 * tool-failure logs, probes (`isProbe` of `agents/session-figures.ts`) counted apart, and the error log of the provider
 * events in scope. Pure: the shell reads and scopes the inputs.
 * Trap: one provider incident records several events (contract run-facts), so incidents are counted by `stop_reason`
 * and `slow_response` events only, never by summing kinds.
 */
import { MODEL_ROLES, TASK_ROLES, type AgentType, type ErrorLog, type ProviderEventKind, type ToolFailures, type ToolProbes } from "../answers.ts";
import { isProbe } from "../agents/session-figures.ts";
import type { RunFacts } from "../base/run-facts.ts";
import type { InsightWave } from "./insights.ts";
import type { ToolFailure } from "./tool-failures.ts";

const AGENT_TYPES: ReadonlySet<string> = new Set<string>([...MODEL_ROLES, ...TASK_ROLES]);
const INCIDENT_KINDS: ReadonlySet<ProviderEventKind> = new Set<ProviderEventKind>(["stop_reason", "slow_response"]);
const UNKNOWN_PROVIDER = "unknown";

function isAgentType(role: string): role is AgentType {
  return AGENT_TYPES.has(role);
}

type ToolCount = { tool: string; count: number; byRole: Partial<Record<AgentType, number>> };

/** The log's entries of agent roles counted per tool split by role, most first. */
function countsByTool(entries: readonly ToolFailure[]): ToolCount[] {
  const byTool = new Map<string, ToolCount>();
  for (const entry of entries) {
    if (!isAgentType(entry.role)) continue;
    const tool = byTool.get(entry.tool) ?? { tool: entry.tool, count: 0, byRole: {} };
    tool.count += 1;
    tool.byRole[entry.role] = (tool.byRole[entry.role] ?? 0) + 1;
    byTool.set(entry.tool, tool);
  }
  return [...byTool.values()].sort((a, b) => b.count - a.count);
}

const isProbeEntry = (entry: ToolFailure) => isProbe(entry.tool, entry.error);

/** Failed calls per tool split by role, probes left out, most failures first; null: no log covers the scope. */
export function failuresOf(entries: readonly ToolFailure[] | null): ToolFailures[] | null {
  if (entries === null) return null;
  const failures = entries.filter((entry) => !isProbeEntry(entry));
  return countsByTool(failures).map(({ tool, count, byRole }) => ({ tool, failures: count, byRole }));
}

/** Probes per tool split by role, most first; null: no log covers the scope. */
export function probesOf(entries: readonly ToolFailure[] | null): ToolProbes[] | null {
  if (entries === null) return null;
  return countsByTool(entries.filter(isProbeEntry)).map(({ tool, count, byRole }) => ({ tool, probes: count, byRole }));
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
