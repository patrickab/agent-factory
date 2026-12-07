/** `contexts.get`: the recorded first contexts of an agent, by its handle (contract `agent-context`). */
import { plural } from "./agent-view.ts";
import { architectDir, readArchitectLog } from "./architect.ts";
import { card } from "./cards.ts";
import { readAgentContexts, readDirContexts, type AgentContext, type AgentSession } from "./context-launcher.ts";
import { scoutDirOf } from "./core-scouts.ts";
import { findTask } from "./core-tasks.ts";
import { findWave } from "./core-waves.ts";
import { feature, spec } from "./feature.ts";
import type { Handlers } from "./feature.ts";
import { orchestratorHome } from "./orchestrator.ts";
import { plannerDir, readPlannerLog } from "./planner.ts";
import { taskReviewsDir } from "./review.ts";
import { FactoryError } from "./util.ts";
import { waveReviewsDir } from "./wave-poke.ts";
import { join } from "node:path";

type Answer = { agent: string; contexts: AgentContext[] };

const TASK_AGENT_TYPES = ["coder", "documenter", "fast-coder", "fast-documenter"];

/** The launches of every session in each of `dirs`. */
async function dirsContexts(dirs: string[]): Promise<AgentContext[]> {
  const perDir = await Promise.all(dirs.map(readDirContexts));
  return perDir.flat().sort((left, right) => left.at.localeCompare(right.at));
}

/** A reviewer handle names a wave (its reviewer) or else a task outside a wave (its task reviewer). */
async function reviewerContexts(id: string): Promise<AgentContext[]> {
  const wave = await findWave(id).catch((error: unknown) => {
    if (error instanceof FactoryError && error.code === "not_found") return null;
    throw error;
  });
  if (wave !== null) {
    const waveId = wave.declaration.id;
    return readAgentContexts({ dir: waveReviewsDir(waveId), id: waveId });
  }
  const task = await findTask(id);
  return readDirContexts(taskReviewsDir(task.sessionId));
}

/** The turn folders of a plan-level agent, one per recorded launch. */
function turnDirs(root: string, events: { kind: string; id: string }[]): string[] {
  return events.filter((event) => event.kind === "launch").map((event) => join(root, event.id));
}

async function agentContexts(handle: string): Promise<AgentContext[]> {
  const split = handle.indexOf(":");
  if (split <= 0) throw new FactoryError("invalid", `contexts.get needs an agent handle <type>:<id>, got "${handle}"`);
  const type = handle.slice(0, split);
  const id = handle.slice(split + 1);
  if (type === "orchestrator") {
    const home = orchestratorHome((await findWave(id)).declaration.id);
    return readAgentContexts({ dir: home.dir, id: home.sessionId });
  }
  if (type === "reviewer") return reviewerContexts(id);
  if (type === "planner") return dirsContexts(turnDirs(plannerDir(id), await readPlannerLog(id)));
  if (type === "architect") return dirsContexts(turnDirs(architectDir(id), await readArchitectLog(id)));
  if (type === "scout") return readDirContexts(join(await scoutDirOf(id), "session"));
  if (TASK_AGENT_TYPES.includes(type)) {
    const task = await findTask(id);
    // The session dir is shared by many tasks: only this task's session.
    const session: AgentSession = { dir: task.sessionDir, id: task.sessionId };
    return readAgentContexts(session);
  }
  throw new FactoryError("invalid", `contexts.get: unknown agent type "${type}"; known: orchestrator, reviewer, planner, architect, scout, ${TASK_AGENT_TYPES.join(", ")}`);
}

const HANDLERS: Handlers = {
  "contexts.get": async (params) => {
    if (typeof params.agent !== "string") throw new FactoryError("invalid", "contexts.get needs agent, a handle <type>:<id>");
    return { agent: params.agent, contexts: await agentContexts(params.agent) };
  },
};

function launchRow(context: AgentContext, index: number): { label: string; text: string } {
  const cache = context.cacheShare === null ? "-" : `${Math.round(context.cacheShare * 100)}%`;
  const tokens = context.parts.reduce((sum, part) => sum + part.tokens, 0);
  return { label: String(index + 1), text: `${context.role}  ${context.at}  cache ${cache}  ${plural(context.parts.length, "part")}  ~${tokens} tokens` };
}

function partsText(context: AgentContext): string {
  return context.parts.map((part) => `## ${part.name} (${part.source}, ${part.stable ? "stable" : "volatile"}, ~${part.tokens} tokens)\n\n${part.text}`).join("\n\n");
}

export const CONTEXT = feature({
  name: "context",
  actions: {
    "contexts.get": spec(
      { summary: "What an agent got at each launch: its first context and cache share", help: [
        "- `agent`: a handle `<type>:<id>`; types orchestrator, reviewer (a wave's, else a standalone task's), planner, architect, scout, coder, documenter, fast-coder, fast-documenter",
        "- Answers `{agent, contexts: {role, at, parts: {name, source, stable, chars, tokens, text}[], cacheShare}[]}` ordered by `at`; `contexts` is [] when none was recorded",
        "- Refused (invalid) for a handle without `<type>:` or an unknown type; not_found when the id names no such wave, task or scout",
      ].join("\n") },
      { agent: { type: "string", description: "Handle <type>:<id>: an agents-table row id, a task's contextHandles or a scout's contextHandle" } },
      ["agent"],
      false,
      (_params, result: Answer) => {
        const latest = result.contexts.at(-1);
        return card("action", "quiet", `${result.agent}: ${plural(result.contexts.length, "launch")}`, {
          rows: result.contexts.map(launchRow),
          text: latest === undefined ? undefined : partsText(latest),
        });
      },
    ),
  },
  get handlers(): Handlers {
    return HANDLERS;
  },
  toolBlurb: '"contexts.get" when an agent acted on something it should or should not have known.',
});
