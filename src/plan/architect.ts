/**
 * The architect of a plan store: a read-only child (`runRoleChild`, role `architect`) that reads the plan, the map and
 * the store's contracts, writes the contracts between the specifications (`contract_write`) and ends with
 * `architect_done`: its decisions and per specification the contracts it provides and consumes (`pi/reviewer-tool.ts`,
 * switched by `ARCHITECT_PLAN_ENV`).
 * - On Pi the tool checks and answers them in its details; on a t3 thread they are the turn's typed handoff (the role
 *   file's schema), checked here by the `recordArchitecture` the runner entry passes in (this tier may not import `pi/`)
 * - Asked by the plan record's `architect: yes` (`architectPending`); `startArchitect` starts its detached runner
 *   (`architect-runner.ts`) as a job of `src/base/job.ts` (`architectJob`, id: the store, the origin a runner argument),
 *   which holds `<architectDir>/lock`; a job is ended when its latest turn has an `end`
 * - Its records live in `<factory home>/architects/<store URI-encoded>/`: `log.jsonl` (turns and their ends), one
 *   directory per turn (its fresh Pi session and `brief.md`), `lock` and `runner.log`
 * - A turn runs in a pi-slot of its own at the central branch's tip (detached), released after the turn
 */
import { mkdir, readdir, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { CONTRACT_DIR, contractsByStability, readContract } from "../wave/contracts.ts";
import { git } from "../base/git.ts";
import { planRecordOf } from "./plan-store.ts";
import { readPlanState } from "./plan-state.ts";
import { type JobKind, startJob } from "../base/job.ts";
import { isBusy } from "../base/util.ts";
import { compose } from "../agents/context-launcher.ts";
import { deliveredUses, goalMap } from "../agents/context-map.ts";
import { recordMapUse } from "../agents/map-use.ts";
import { Log, record } from "memory-store";
import type { AgentLaunch, SpecificationContracts } from "../answers.ts";
import type { PiEvent } from "../pool/pi-slot-host.ts";
import { composedPrompt, runRoleChild, withRoleSlot, type ComposedPrompt } from "../agents/role-child.ts";
import { runCommand } from "../base/run.ts";
import { factoryHome, loadSettings, resolveSettings, roleTier } from "../base/settings.ts";
import { ls } from "../base/store.ts";
import { ROLES } from "../agents/agent-roles.ts";
import { saveDeadTaskWork } from "../task/merge.ts";

export const ARCHITECT_PLAN_ENV = ROLES.architect.planValue;
export const ARCHITECT_DONE_TOOL = "architect_done";

type Decision = { decision: string; reason: string };
type ArchitectDone = { decisions: Decision[]; specifications: SpecificationContracts[] };
/** `architect_done`'s check of a thread's handoff against the plan's store; throws why it is refused. */
export type RecordArchitecture = (store: string, done: ArchitectDone) => Promise<ArchitectDone>;
export type ArchitectEvent =
  | { at: string; kind: "launch"; id: string; agent: AgentLaunch }
  | { at: string; kind: "turn"; id: string; origin: string | null }
  | ({ at: string; kind: "end"; id: string; state: "done" } & ArchitectDone)
  | { at: string; kind: "end"; id: string; state: "failed"; error: string };
type Distribute<T> = T extends unknown ? Omit<T, "at"> : never;

const architectsRoot = (): string => join(factoryHome(), "architects");
export const architectDir = (store: string): string => join(architectsRoot(), encodeURIComponent(store));

const architectTurn = record("architect_turn", { describe: "an architect turn's start and end", fields: {} });
const architectLog = (store: string) => new Log(architectTurn, join(architectDir(store), "log.jsonl"), {});

export async function readArchitectLog(store: string): Promise<ArchitectEvent[]> {
  const actions = await architectLog(store).since(0);
  return actions.map((action) => ({ at: action.at, ...action.data }) as ArchitectEvent);
}

/** The store's latest turn, undefined before its first. */
type ArchitectTurnEvent = Extract<ArchitectEvent, { kind: "turn" }>;
const latestTurn = (events: ArchitectEvent[]): ArchitectTurnEvent | undefined =>
  events.findLast((event): event is ArchitectTurnEvent => event.kind === "turn");

/** The architect of a plan store as a detached job: its record is the store's `log.jsonl`. */
export const architectJob: JobKind<ArchitectEvent[]> = {
  name: "architect",
  runner: join(import.meta.dirname, "architect-runner.ts"),
  files: (store) => ({ lock: join(architectDir(store), "lock"), log: join(architectDir(store), "runner.log") }),
  ids: async () => {
    const entries = await readdir(architectsRoot(), { withFileTypes: true }).catch(() => []);
    return entries.filter((entry) => entry.isDirectory()).map((entry) => decodeURIComponent(entry.name));
  },
  read: readArchitectLog,
  ended: (events) => {
    const turn = latestTurn(events);
    return turn !== undefined && events.some((event) => event.kind === "end" && event.id === turn.id);
  },
  origin: (events) => latestTurn(events)?.origin ?? null,
};

export async function appendArchitectEvent(store: string, event: Distribute<ArchitectEvent>): Promise<void> {
  await architectLog(store).event(event, "factory");
}

// DECISION GATE: Whether a plan store needs the architect: factory, from its plan record's `architect: yes` until a done turn; never by default
/** Whether the store's plan record asks for the architect and no turn of it ended done. */
export async function architectPending(store: string): Promise<boolean> {
  const plan = await readPlanState(store);
  if (plan === null) return false;
  const { record } = await planRecordOf(plan);
  if (record.architect !== "yes") return false;
  return !(await readArchitectLog(store)).some((event) => event.kind === "end" && event.state === "done");
}

/** The contracts of each specification from the store's last done architect turn; empty before one. */
export async function architectContracts(store: string): Promise<SpecificationContracts[]> {
  const done = (await readArchitectLog(store)).findLast((event) => event.kind === "end" && event.state === "done");
  return done?.kind === "end" && done.state === "done" ? done.specifications : [];
}

/** Starts the store's detached architect runner; false when one lives. */
export async function startArchitect(store: string, origin: string | null): Promise<boolean> {
  return await startJob(architectJob, store, { env: process.env, cwd: import.meta.dirname, args: [origin ?? ""] }).then(
    () => true,
    (error: unknown) => {
      if (isBusy(error)) return false;
      throw error;
    },
  );
}

/** Every contract of the store with its facts. */
async function contractsSection(store: string): Promise<string[]> {
  const entries = await ls(store, CONTRACT_DIR);
  const names = [...(entries?.dirs ?? []), ...(entries?.facts ?? [])].map((path) => basename(path, ".md"));
  if (names.length === 0) return ["(none)"];
  const texts = await Promise.all(contractsByStability(names).map(async (name) => [`### ${name}`, "", ...[...(await readContract(store, name, true))].map(([path, text]) => `#### ${path}\n\n${text}\n`)]));
  return texts.flat();
}

/** The architect's brief in `worktree`; the overviews its map holds are recorded for the session `sessionId`. */
async function architectBrief(input: ArchitectInput, worktree: string, sessionId: string): Promise<ComposedPrompt> {
  const map = await goalMap(worktree, input.planDocument);
  await recordMapUse(input.plan, deliveredUses(map.delivered, "architect", sessionId));
  const context = await compose("architect", {
    root: worktree,
    ...map.inputs,
    planDocument: input.planDocument,
    planContracts: (await contractsSection(input.plan)).join("\n").trim(),
    header: `# Architecting the plan ${input.plan}\n\nThe code is in ${worktree} (the plan's central branch, read only).`,
    instruction: `Write the contracts between the plan's specifications with contract_write, then end the turn with ${ARCHITECT_DONE_TOOL}: per specification id the contracts it provides and consumes.`,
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

type ArchitectInput = { plan: string; repo: string; branch: string; planDocument: string; origin: string | null };

/** One turn: its directory, pi-slot and child; the done call's details, or why it failed. */
async function architectTurnResult(input: ArchitectInput, turn: string, log: (text: string) => void, recordArchitecture: RecordArchitecture): Promise<ArchitectDone | string> {
  const dir = join(architectDir(input.plan), turn);
  await mkdir(dir, { recursive: true });
  const tip = await git(runCommand, input.repo, ["rev-parse", `${input.branch}^{commit}`]);
  // DECISION GATE: Architect tier and thinking: factory, from the repo's `architect` role tier; thinking fixed at medium
  const settings = resolveSettings([await loadSettings(input.repo)]);
  const tier = roleTier(settings, "architect");
  const agent: AgentLaunch = { tier, model: settings.models[tier], thinking: "medium" };
  const values = { [ARCHITECT_PLAN_ENV]: input.plan };
  const slotRequest = { repo: input.repo, checkout: { commit: tip }, owner: { kind: "plan" as const, id: input.plan }, child: false, cancelled: () => false, saveDeadHolderWork: saveDeadTaskWork };
  const run = await withRoleSlot(slotRequest, async (slot) => {
    const briefFile = join(dir, "brief.md");
    const sessionId = crypto.randomUUID();
    const brief = await architectBrief(input, slot.dir, sessionId);
    await writeFile(briefFile, brief.text);
    const prompt = `The plan needs your architecture: its brief is in ${briefFile}, read it with the read tool.`;
    const launch = { slot, dir, sessionId, agentRole: "architect" as const, handle: `architect:${input.plan}`, caller: { kind: "plan" as const, id: input.plan }, agent, rolePrompt: undefined, prompt, promptParts: brief.parts, values, log, cancelled: () => false };
    await appendArchitectEvent(input.plan, { kind: "launch", id: turn, agent });
    return await runRoleChild("architect", launch);
  });
  if (run === null) return "the architect got no agent slot";
  if (run.end.kind !== "settled") return `the architect's run ended ${run.end.kind}: ${run.end.error}`;
  if (run.edited.length > 0) return `the architect changed its worktree (${run.edited.join(", ")})`;
  // The thread's handoff is already valid against the role file's schema, which mirrors the tool's parameters.
  if (run.handoff !== null) return await recordArchitecture(input.plan, run.handoff as ArchitectDone);
  return architectDone(run.events) ?? `the architect ended without ${ARCHITECT_DONE_TOOL}`;
}

/** Runs one architect turn between its `turn` and `end` events; answers why it failed, null when done. */
export async function runArchitect(input: ArchitectInput, log: (text: string) => void, recordArchitecture: RecordArchitecture): Promise<string | null> {
  const id = crypto.randomUUID();
  await appendArchitectEvent(input.plan, { kind: "turn", id, origin: input.origin });
  const result = await architectTurnResult(input, id, log, recordArchitecture).catch((error: unknown) => (error instanceof Error ? error.message : String(error)));
  if (typeof result === "string") {
    await appendArchitectEvent(input.plan, { kind: "end", id, state: "failed", error: result });
    return result;
  }
  await appendArchitectEvent(input.plan, { kind: "end", id, state: "done", decisions: result.decisions, specifications: result.specifications });
  return null;
}
