/**
 * The values an agent's tools and hooks read: from the assignment file of a slot's host pi, else from process.env.
 * Consumes: the assignment file the pi-slot host writes (`ASSIGNMENT_ENV`). Provides: `agentValue` and friends.
 */
import { readFileSync } from "node:fs";
import { ARCHITECT_PLAN_ENV } from "../architect.ts";
import { ORCHESTRATOR_PLAN_ENV, ORCHESTRATOR_QUESTION_TASK_ENV, ORCHESTRATOR_WAVE_ENV, ORCHESTRATOR_WORKTREE_ENV } from "../orchestrator.ts";
import { PLANNER_PLAN_ENV, PLANNER_REPO_ENV } from "../planner.ts";
import { DIFF_WATCH_ENV, REVIEW_DIFF_ENV } from "../review.ts";
import { AGENT_ROLE_ENV } from "../role-settings.ts";
import { TASK_SESSION_ENV } from "../runner.ts";
import { SCOUT_COMMIT_ENV, SCOUT_DIR_ENV, SCOUT_ID_ENV, SCOUT_STORE_ENV } from "../scouts.ts";
import { AGENT_HELD_ENV } from "../test-slots.ts";
import { TASK_WAVE_ENV } from "../wave-poke.ts";

/** Set only in the environment of a host's pi: the absolute path of the assignment file. */
export const ASSIGNMENT_ENV = "FACTORY_PI_SLOT_ASSIGNMENT";

/** A wave reviewer's wave, task and plan store (`reviewer-tool.ts`). */
export const REVIEW_WAVE_ENV = "FACTORY_REVIEW_WAVE";
export const REVIEW_TASK_ENV = "FACTORY_REVIEW_TASK";
export const REVIEW_PLAN_ENV = "FACTORY_REVIEW_PLAN";

/** Every variable name an agent's tools or hooks read as an agent value. */
export const AGENT_VALUE_NAMES: readonly string[] = [
  AGENT_ROLE_ENV,
  AGENT_HELD_ENV,
  TASK_SESSION_ENV,
  TASK_WAVE_ENV,
  "FACTORY_TASK_LOCK",
  "PI_SESSION_ID",
  "FACTORY_BASE",
  ORCHESTRATOR_PLAN_ENV,
  ORCHESTRATOR_WAVE_ENV,
  ORCHESTRATOR_QUESTION_TASK_ENV,
  ORCHESTRATOR_WORKTREE_ENV,
  PLANNER_PLAN_ENV,
  PLANNER_REPO_ENV,
  ARCHITECT_PLAN_ENV,
  REVIEW_WAVE_ENV,
  REVIEW_TASK_ENV,
  REVIEW_PLAN_ENV,
  REVIEW_DIFF_ENV,
  DIFF_WATCH_ENV,
  SCOUT_ID_ENV,
  SCOUT_DIR_ENV,
  SCOUT_STORE_ENV,
  SCOUT_COMMIT_ENV,
];

interface AssignmentFile {
  systemPrompt: string;
  values: Record<string, string>;
  startedAt: number;
}

const PROCESS_STARTED_AT = Date.now();

/** The current assignment; null while the file is missing. */
function readAssignment(path: string): AssignmentFile | null {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw new Error(`Cannot read assignment file ${path}: ${(error as Error).message}`);
  }
  try {
    const assignment = JSON.parse(text) as AssignmentFile;
    if (typeof assignment.values !== "object" || assignment.values === null) throw new Error("no values object");
    return assignment;
  } catch (error) {
    throw new Error(`Malformed assignment file ${path}: ${(error as Error).message}`);
  }
}

export function agentValue(name: string): string | undefined {
  const path = process.env[ASSIGNMENT_ENV];
  if (!path) return process.env[name];
  return readAssignment(path)?.values[name];
}

/** Every current value, for the environment of a child process. */
export function agentValues(): Record<string, string> {
  const path = process.env[ASSIGNMENT_ENV];
  if (path) return { ...readAssignment(path)?.values };
  const values: Record<string, string> = {};
  for (const name of AGENT_VALUE_NAMES) {
    const value = process.env[name];
    if (value !== undefined) values[name] = value;
  }
  return values;
}

/** The environment of a child process an extension starts: the pi's own, its agent values from the assignment. */
export function agentChildEnv(): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = { ...process.env };
  for (const name of AGENT_VALUE_NAMES) delete env[name];
  return { ...env, ...agentValues() };
}

/** The assignment's system prompt; undefined outside a host's pi or while there is no assignment. */
export function assignmentSystemPrompt(): string | undefined {
  const path = process.env[ASSIGNMENT_ENV];
  return path ? readAssignment(path)?.systemPrompt : undefined;
}

export function assignmentStartedAt(): number {
  const path = process.env[ASSIGNMENT_ENV];
  if (!path) return PROCESS_STARTED_AT;
  return readAssignment(path)?.startedAt ?? PROCESS_STARTED_AT;
}

/** A user's own Pi session is not a factory pi. */
export function isFactoryPi(): boolean {
  return ASSIGNMENT_ENV in process.env || AGENT_ROLE_ENV in process.env;
}
