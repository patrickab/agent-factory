/**
 * The architect of a plan: a read-only Pi child (`runRoleChild`, role `architect`) that reads the plan, its execution plan,
 * the map and the store's contracts, writes the contracts between the waves (`contract_write`) and ends with
 * `architect_done`: its decisions and per wave the contracts it provides and consumes (`pi/reviewer-tool.ts`, switched
 * by `ARCHITECT_PLAN_ENV`).
 * - Its records live beside the planner's, in `<factory home>/planners/<store URI-encoded>/architect/`: `log.jsonl`
 *   (turns and their ends) and one directory per turn (its fresh Pi session and `brief.md`)
 * - A turn runs inside the planner's runner, under its lock, in a detached worktree of its own, removed after the turn
 * - Imports no feature module: `feature-planner.ts` and `planner-runner.ts` import it
 */
import { mkdir, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { CONTRACT_DIR, contractsByStability, readContract } from "./contracts.ts";
import { plannedStates, readExecutionPlan } from "./execution-plan.ts";
import { git } from "./git.ts";
import { worktreePath } from "./launch.ts";
import { mapSection, plannerDir } from "./planner.ts";
import { Log, record } from "./records.ts";
import type { AgentLaunch } from "./state.ts";
import { agentMap, mapFacts, type MapFile } from "./repo-map.ts";
import { runRoleChild } from "./review.ts";
import { runCommand, type Exec } from "./run.ts";
import { loadSettings, resolveSettings, roleTier } from "./settings.ts";
import { ls } from "./store.ts";
import { jsonLines } from "./util.ts";

export const ARCHITECT_PLAN_ENV = "FACTORY_ARCHITECT_PLAN";
export const ARCHITECT_DONE_TOOL = "architect_done";
const ARCHITECT_TOOLS = `read,grep,find,ls,map_read,contract_write,${ARCHITECT_DONE_TOOL}`;

export type WaveContracts = { tag: string; provides: string[]; consumes: string[] };
type Decision = { decision: string; reason: string };
type ArchitectDone = { decisions: Decision[]; waves: WaveContracts[] };
export type ArchitectEvent =
  | { at: string; kind: "launch"; id: string; agent: AgentLaunch }
  | { at: string; kind: "turn"; id: string; executionPlanAt: string; origin: string | null }
  | ({ at: string; kind: "end"; id: string; state: "done" } & ArchitectDone)
  | { at: string; kind: "end"; id: string; state: "failed"; error: string };
type Distribute<T> = T extends unknown ? Omit<T, "at"> : never;

export const architectDir = (store: string): string => join(plannerDir(store), "architect");

const architectTurn = record("architect_turn", { describe: "an architect turn's start and end", fields: {} });
const architectLog = (store: string) => new Log(architectTurn, join(architectDir(store), "log.jsonl"), {});

export async function readArchitectLog(store: string): Promise<ArchitectEvent[]> {
  const actions = await architectLog(store).since(0);
  return actions.map((action) => ({ at: action.at, ...action.data }) as ArchitectEvent);
}

export async function appendArchitectEvent(store: string, event: Distribute<ArchitectEvent>): Promise<void> {
  await architectLog(store).event(event, "factory");
}

// DECISION GATE: Whether the architect runs before the planned waves: the planner's plan_done request (`architect`), read from its log
/** Whether the current execution-plan version asks for an architect turn and none ended done for it. */
export async function architectPending(store: string): Promise<boolean> {
  const plan = await readExecutionPlan(store);
  if (plan === null || !plan.architect) return false;
  const events = await readArchitectLog(store);
  const turnsOfVersion = new Set(events.filter((event) => event.kind === "turn" && event.executionPlanAt === plan.at).map((event) => event.id));
  return !events.some((event) => event.kind === "end" && event.state === "done" && turnsOfVersion.has(event.id));
}

/** Per execution-plan tag the contracts of the newest turn that ended done; empty when none did. */
export async function architectWaveContracts(store: string): Promise<Map<string, { provides: string[]; consumes: string[] }>> {
  const lastDone = (await readArchitectLog(store)).findLast((event) => event.kind === "end" && event.state === "done");
  if (lastDone === undefined || lastDone.kind !== "end" || lastDone.state !== "done") return new Map();
  return new Map(lastDone.waves.map(({ tag, provides, consumes }) => [tag, { provides, consumes }]));
}

/** The map files the reading lists of the entries not declared yet name, whole. */
async function readingListSection(store: string, mapFiles: MapFile[]): Promise<string[]> {
  const planned = (await plannedStates(store)).filter((entry) => entry.state === "planned");
  const reading = new Set(planned.flatMap((entry) => entry.reading));
  const files = mapFiles.filter((file) => reading.has(file.path));
  return ["## The reading lists of the waves not started", "", mapFacts(files) || "(none)", ""];
}

/** Every contract of the store with its facts. */
async function contractsSection(store: string, worktree: string): Promise<string[]> {
  const entries = await ls(store, CONTRACT_DIR, worktree);
  const names = [...(entries?.dirs ?? []), ...(entries?.facts ?? [])].map((path) => basename(path, ".md"));
  if (names.length === 0) return ["(none)"];
  const texts = await Promise.all(contractsByStability(names).map(async (name) => [`### ${name}`, "", ...[...(await readContract(store, name))].map(([path, text]) => `#### ${path}\n\n${text}\n`)]));
  return texts.flat();
}

async function architectBrief(input: ArchitectInput, worktree: string): Promise<string> {
  const map = await agentMap(worktree);
  // A rendered map holds the reading lists' files already; the plan names each wave's list.
  const readingLists = map.rendered === null ? await readingListSection(input.store, map.files) : [];
  return [
    ...mapSection(map),
    "",
    ...readingLists,
    "## The plan",
    "",
    input.planDocument,
    "",
    "## The plan's contracts",
    "",
    ...(await contractsSection(input.store, worktree)),
    "",
    `# Architecting the plan ${input.store}`,
    "",
    `The code is in ${worktree} (the plan's central branch, read only).`,
    "",
    `Write the contracts between the waves with contract_write, then end the turn with ${ARCHITECT_DONE_TOOL}.`,
  ].join("\n");
}

type ArchitectOutputEvent = { type?: string; toolName?: string; isError?: boolean; result?: { details?: ArchitectDone } };

/** The details of the last successful `architect_done` in the child's JSONL stdout, null when none. */
function architectDone(stdout: string): ArchitectDone | null {
  let done: ArchitectDone | null = null;
  for (const event of jsonLines<ArchitectOutputEvent>(stdout)) {
    if (event.type === "tool_execution_end" && event.toolName === ARCHITECT_DONE_TOOL && !event.isError) done = event.result?.details ?? null;
  }
  return done;
}

type ArchitectInput = { store: string; repo: string; branch: string; planDocument: string; origin: string | null };

/** One turn: its directory, worktree and child; the done call's details, or why it failed. */
async function architectTurnResult(input: ArchitectInput, turn: string, log: (text: string) => void, exec: Exec): Promise<ArchitectDone | string> {
  const dir = join(architectDir(input.store), turn);
  const worktree = worktreePath(input.repo, `architect-${turn.slice(0, 8)}`);
  try {
    await mkdir(dir, { recursive: true });
    await git(runCommand, input.repo, ["worktree", "add", "--quiet", "--detach", worktree, input.branch]);
    const briefFile = join(dir, "brief.md");
    await writeFile(briefFile, await architectBrief(input, worktree));
    // DECISION GATE: Architect tier and thinking: factory, from the repo's `architect` role tier; thinking fixed at medium
    const settings = resolveSettings([await loadSettings(input.repo)]);
    const tier = roleTier(settings, "architect");
    const agent: AgentLaunch = { tier, model: settings.models[tier], thinking: "medium" };
    const env = { PI_CACHE_RETENTION: "short", [ARCHITECT_PLAN_ENV]: input.store };
    const prompt = `The plan needs your architecture: its brief is in ${briefFile}, read it with the read tool.`;
    const launch = { cwd: worktree, worktree, dir, tools: ARCHITECT_TOOLS, agent, rolePrompt: undefined, prompt, env, log, cancelled: () => false, takesAgentSlot: true };
    await appendArchitectEvent(input.store, { kind: "launch", id: turn, agent });
    const run = await runRoleChild(exec, "architect", launch);
    if (run === null) return "the architect got no agent slot";
    if (run.child.exitCode !== 0) return `the architect exited with ${run.child.exitCode}`;
    if (run.edited.length > 0) return `the architect changed its worktree (${run.edited.join(", ")})`;
    return architectDone(run.child.stdout) ?? `the architect ended without ${ARCHITECT_DONE_TOOL}`;
  } finally {
    await runCommand(["git", "worktree", "remove", "--force", worktree], { cwd: input.repo });
  }
}

/** Runs one architect turn between its `turn` and `end` events; answers why it failed, null when done. */
export async function runArchitect(exec: Exec, input: ArchitectInput, log: (text: string) => void): Promise<string | null> {
  const id = crypto.randomUUID();
  const executionPlanAt = (await readExecutionPlan(input.store))?.at ?? "";
  await appendArchitectEvent(input.store, { kind: "turn", id, executionPlanAt, origin: input.origin });
  const result = await architectTurnResult(input, id, log, exec).catch((error: unknown) => (error instanceof Error ? error.message : String(error)));
  if (typeof result === "string") {
    await appendArchitectEvent(input.store, { kind: "end", id, state: "failed", error: result });
    return result;
  }
  await appendArchitectEvent(input.store, { kind: "end", id, state: "done", decisions: result.decisions, waves: result.waves });
  return null;
}
