/**
 * A plan store's own log and its kept fold (contract `plan-state`): whether a plan was declared, landed, failed to land
 * and which minors waves it declared. Files in `<memoryStoreRoot()>/<store>/run/`:
 * - `plan.jsonl`: a memory-store `Log`, one `event` action per `PlanEvent`
 * - `plan-state.json`: the fold of the whole log, rewritten after every append; readers read only this
 * - `plan-state.lock`: held by every append (`plan.lock` is the `Log`'s own lock)
 */
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { Log, record } from "memory-store";
import { withLock } from "./lock.ts";
import { memoryStoreRoot } from "./store.ts";
import { ifMissing, writeAtomic } from "./util.ts";

export type PlanEvent = { at: string } & (
  | { kind: "declared"; repo: string; planName: string; branch: string; worktree: string; target: string; brainstormRepo: string; origin: string | null }
  | { kind: "landed"; target: string; commit: string }
  | { kind: "landing_failed"; reason: string }
  | { kind: "minors_declared"; wave: string }
);

/** A plan event as its writer gives it: `at` is stamped at the append. */
export type NewPlanEvent = PlanEvent extends infer Event ? (Event extends PlanEvent ? Omit<Event, "at"> : never) : never;

export interface PlanState {
  plan: string;
  planName: string;
  repo: string;
  branch: string;
  worktree: string;
  target: string;
  /** The repository whose brainstorm holds the plan record. */
  brainstormRepo: string;
  origin: string | null;
  stage: "open" | "landed" | "landing_failed";
  /** The last landing; kept until a later one replaces it. */
  landed: { target: string; commit: string; at: string } | null;
  /** The last failed landing; cleared by a landing. */
  landingFailure: { reason: string; at: string } | null;
  minorsWaves: string[];
}

const PLAN_RECORD = record("plan", { describe: "A plan's declaration and the events its state folds from", fields: {} });
const LOCK_WAIT_MS = 10_000;

const runDir = (store: string) => join(memoryStoreRoot(), store, "run");
const planLog = (store: string) => new Log(PLAN_RECORD, join(runDir(store), "plan.jsonl"), {});
const statePath = (store: string) => join(runDir(store), "plan-state.json");

function applyEvent(store: string, state: PlanState | null, event: PlanEvent): PlanState {
  if (event.kind === "declared") {
    const { kind: _kind, at: _at, ...declared } = event;
    return { plan: store, ...declared, stage: "open", landed: null, landingFailure: null, minorsWaves: [] };
  }
  if (state === null) throw new Error(`plan ${store}: its log starts with ${event.kind}, not declared`);
  switch (event.kind) {
    case "landed":
      return { ...state, stage: "landed", landed: { target: event.target, commit: event.commit, at: event.at }, landingFailure: null };
    case "landing_failed":
      return { ...state, stage: "landing_failed", landingFailure: { reason: event.reason, at: event.at } };
    case "minors_declared":
      return { ...state, minorsWaves: [...state.minorsWaves, event.wave] };
  }
}

/** The plan's state after `events`, oldest first; null for none. */
function foldPlan(store: string, events: readonly PlanEvent[]): PlanState | null {
  return events.reduce<PlanState | null>((state, event) => applyEvent(store, state, event), null);
}

/** The kept fold of `store`; null when the store is no plan. */
export async function readPlanState(store: string): Promise<PlanState | null> {
  const text = await ifMissing(readFile(statePath(store), "utf8"), null);
  if (text === null) return null;
  try {
    return JSON.parse(text) as PlanState;
  } catch (error) {
    throw new Error(`plan ${store}: ${statePath(store)} is corrupt: ${(error as Error).message}`);
  }
}

/**
 * Appends one event under the plan lock and rewrites the fold of the whole log, so a fold a crash left behind heals.
 * `event` may be a function of the current state (a compare-and-append): null appends nothing. Answers the state after it.
 */
export async function appendPlanEvent(store: string, event: NewPlanEvent | ((state: PlanState | null) => Promise<NewPlanEvent | null>)): Promise<PlanState | null> {
  await mkdir(runDir(store), { recursive: true });
  return withLock(join(runDir(store), "plan-state.lock"), `plan ${store} is busy: another process writes its log, try again`, LOCK_WAIT_MS, async () => {
    const log = planLog(store);
    const events = (await log.since(0)).map((action) => action.data as PlanEvent);
    const current = foldPlan(store, events);
    const chosen = typeof event === "function" ? await event(current) : event;
    if (chosen === null) return current;
    const written = { ...chosen, at: new Date().toISOString() } as PlanEvent;
    await log.event({ ...written }, "factory");
    const state = foldPlan(store, [...events, written]);
    await writeAtomic(statePath(store), `${JSON.stringify(state, null, 2)}\n`);
    return state;
  });
}
