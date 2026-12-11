/** The contexts namespace: `contexts.get`, the recorded first contexts of an agent, by its handle (contract `agent-context`). */
import { str } from "@earendil-works/pi-schema";
import { action, namespace } from "./action.ts";
import { handleRecords, sessionRecords } from "../agents/agent-runs.ts";
import { MODEL_ROLES, TASK_ROLES } from "../answers.ts";
import { card } from "../base/card.ts";
import { readAgentContexts, type AgentContext } from "../agents/agent-contexts.ts";
import { FactoryError, plural } from "../base/util.ts";

const HANDLE_TYPES: readonly string[] = [...new Set([...MODEL_ROLES, ...TASK_ROLES])];

/** The launches of every session the agent's records name, ordered by `at`. */
async function agentContexts(handle: string): Promise<AgentContext[]> {
  const split = handle.indexOf(":");
  const isHandle = split > 0 && split < handle.length - 1;
  if (!isHandle) throw new FactoryError("invalid", `contexts.get needs an agent handle <type>:<id>, got "${handle}"`);
  const type = handle.slice(0, split);
  if (!HANDLE_TYPES.includes(type)) throw new FactoryError("invalid", `contexts.get: unknown agent type "${type}"; known: ${HANDLE_TYPES.join(", ")}`);
  const sessions = sessionRecords(await handleRecords(handle)).map((record) => record.session);
  const perSession = await Promise.all(sessions.map(readAgentContexts));
  return perSession.flat().sort((left, right) => left.at.localeCompare(right.at));
}

function launchRow(context: AgentContext, index: number): { label: string; text: string } {
  const cache = context.cacheShare === null ? "-" : `${Math.round(context.cacheShare * 100)}%`;
  const tokens = context.parts.reduce((sum, part) => sum + part.tokens, 0);
  return { label: String(index + 1), text: `${context.role}  ${context.at}  cache ${cache}  ${plural(context.parts.length, "part")}  ~${tokens} tokens` };
}

function partsText(context: AgentContext): string {
  return context.parts.map((part) => `## ${part.name} (${part.source}, ${part.stable ? "stable" : "volatile"}, ~${part.tokens} tokens)\n\n${part.text}`).join("\n\n");
}

export const CONTEXTS = namespace({
  name: "contexts",
  actions: {
    "contexts.get": action({
      summary: "What an agent got at each launch: its first context and cache share",
      help: [
        "- `agent`: a handle `<type>:<id>`; types orchestrator, reviewer (a wave's, else a standalone task's), architect, scout, coder, documenter",
        "- Answers `{agent, contexts: {role, at, parts: {name, source, stable, chars, tokens, text}[], cacheShare}[]}` ordered by `at`; `contexts` is [] when none was recorded",
        "- Refused (invalid) for a handle without `<type>:` or an unknown type; not_found when the id names no such wave, task or scout",
      ].join("\n"),
      params: { agent: str({ description: "Handle <type>:<id>: an agents-table row id, a task's contextHandles or a scout's contextHandle" }) },
      mutates: false,
      run: async (params) => ({ agent: params.agent, contexts: await agentContexts(params.agent) }),
      view: (result) => {
        const latest = result.contexts.at(-1);
        return card("action", "quiet", `${result.agent}: ${plural(result.contexts.length, "launch")}`, {
          rows: result.contexts.map(launchRow),
          text: latest === undefined ? undefined : partsText(latest),
        });
      },
    }),
  },
  toolBlurb: '"contexts.get" when an agent acted on something it should or should not have known.',
});
