/**
 * The architect of a plan: a read-only Pi child (`runRoleChild`, role `architect`) that reads the plan, its execution plan,
 * the map and the store's contracts, writes the contracts between the waves (`contract_write`) and ends with
 * `architect_done`: its decisions and per wave the contracts it provides and consumes (`pi/reviewer-tool.ts`, switched
 * by `ARCHITECT_PLAN_ENV`).
 * - Its records live beside the planner's, in `<factory home>/planners/<store URI-encoded>/architect/`: `log.jsonl`
 *   (turns and their ends) and one directory per turn (its fresh Pi session and `brief.md`)
 * - A turn runs inside the planner's runner, under its lock, in a pi-slot of its own at the central branch's tip
 *   (detached), released after the turn
 * - Imports no feature module: `feature-planner.ts` and `planner-runner.ts` import it
 */
import { mkdir, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { CONTRACT_DIR, contractsByStability, readContract } from "./contracts.ts";
import { plannedStates, readExecutionPlan } from "./execution-plan.ts";
import { git } from "./git.ts";
import { plannerDir } from "./planner.ts";
import { compose, mapPart } from "./context-launcher.ts";
import { Log, record } from "memory-store";
import type { AgentLaunch } from "./state.ts";
import type { PiEvent } from "./pi-slot-host.ts";
import { composedPrompt, runRoleChild, withRoleSlot, type ComposedPrompt } from "./review.ts";
import { runCommand } from "./run.ts";
import { loadSettings, resolveSettings, roleTier } from "./settings.ts";
import { ls } from "./store.ts";

export const ARCHITECT_PLAN_ENV = "FACTORY_ARCHITECT_PLAN";
export const ARCHITECT_DONE_TOOL = "architect_done";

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

/** Every contract of the store with its facts. */
async function contractsSection(store: string): Promise<string[]> {
  const entries = await ls(store, CONTRACT_DIR);
  const names = [...(entries?.dirs ?? []), ...(entries?.facts ?? [])].map((path) => basename(path, ".md"));
  if (names.length === 0) return ["(none)"];
  const texts = await Promise.all(contractsByStability(names).map(async (name) => [`### ${name}`, "", ...[...(await readContract(store, name))].map(([path, text]) => `#### ${path}\n\n${text}\n`)]));
  return texts.flat();
}

async function architectBrief(input: ArchitectInput, worktree: string): Promise<ComposedPrompt> {
  const planned = (await plannedStates(input.store)).filter((entry) => entry.state === "planned");
  const reading = [...new Set(planned.flatMap((entry) => entry.reading))];
  const context = await compose("architect", {
    root: worktree,
    map: await mapPart(worktree, reading),
    plan: input.planDocument,
    planContracts: (await contractsSection(input.store)).join("\n").trim(),
    header: `# Architecting the plan ${input.store}\n\nThe code is in ${worktree} (the plan's central branch, read only).`,
    instruction: `Write the contracts between the waves with contract_write, then end the turn with ${ARCHITECT_DONE_TOOL}.`,
  });
  return composedPrompt(context);
}

type ArchitectOutputEvent = { type?: string; toolName?: string; isError?: boolean; result?: { details?: ArchitectDone } };

/** The details of the last successful `architect_done` in the child's events, null when none. */
function architectDone(events: readonly PiEvent[]): ArchitectDone | null {
  let done: ArchitectDone | null = null;
  for (const event of events as ArchitectOutputEvent[]) {
    if (event.type === "tool_execution_end" && event.toolName === ARCHITECT_DONE_TOOL && !event.isError) done = event.result?.details ?? null;
  }
  return done;
}

type ArchitectInput = { store: string; repo: string; branch: string; planDocument: string; origin: string | null };

/** One turn: its directory, pi-slot and child; the done call's details, or why it failed. */
async function architectTurnResult(input: ArchitectInput, turn: string, log: (text: string) => void): Promise<ArchitectDone | string> {
  const dir = join(architectDir(input.store), turn);
  await mkdir(dir, { recursive: true });
  const tip = await git(runCommand, input.repo, ["rev-parse", `${input.branch}^{commit}`]);
  // DECISION GATE: Architect tier and thinking: factory, from the repo's `architect` role tier; thinking fixed at medium
  const settings = resolveSettings([await loadSettings(input.repo)]);
  const tier = roleTier(settings, "architect");
  const agent: AgentLaunch = { tier, model: settings.models[tier], thinking: "medium" };
  const values = { [ARCHITECT_PLAN_ENV]: input.store };
  const slotRequest = { repo: input.repo, checkout: { commit: tip }, owner: { kind: "plan" as const, id: input.store }, child: false, cancelled: () => false };
  const run = await withRoleSlot(slotRequest, async (slot) => {
    const briefFile = join(dir, "brief.md");
    const brief = await architectBrief(input, slot.dir);
    await writeFile(briefFile, brief.text);
    const prompt = `The plan needs your architecture: its brief is in ${briefFile}, read it with the read tool.`;
    const launch = { slot, dir, sessionId: crypto.randomUUID(), agentRole: "architect" as const, agent, rolePrompt: undefined, prompt, promptParts: brief.parts, values, log, cancelled: () => false };
    await appendArchitectEvent(input.store, { kind: "launch", id: turn, agent });
    return await runRoleChild("architect", launch);
  });
  if (run === null) return "the architect got no agent slot";
  if (run.end.kind !== "settled") return `the architect's run ended ${run.end.kind}: ${run.end.error}`;
  if (run.edited.length > 0) return `the architect changed its worktree (${run.edited.join(", ")})`;
  return architectDone(run.events) ?? `the architect ended without ${ARCHITECT_DONE_TOOL}`;
}

/** Runs one architect turn between its `turn` and `end` events; answers why it failed, null when done. */
export async function runArchitect(input: ArchitectInput, log: (text: string) => void): Promise<string | null> {
  const id = crypto.randomUUID();
  const executionPlanAt = (await readExecutionPlan(input.store))?.at ?? "";
  await appendArchitectEvent(input.store, { kind: "turn", id, executionPlanAt, origin: input.origin });
  const result = await architectTurnResult(input, id, log).catch((error: unknown) => (error instanceof Error ? error.message : String(error)));
  if (typeof result === "string") {
    await appendArchitectEvent(input.store, { kind: "end", id, state: "failed", error: result });
    return result;
  }
  await appendArchitectEvent(input.store, { kind: "end", id, state: "done", decisions: result.decisions, waves: result.waves });
  return null;
}
