/**
 * The values an agent's tools and hooks read: only from the assignment file of a slot's host pi, or, for a t3 thread's
 * tool call (`agent-call.ts`), from the thread record (`agents/tool-server.ts`), which has the same shape plus
 * its role and workspace. Without `ASSIGNMENT_ENV` (a user's own Pi session) there are no agent values.
 * Consumes: the file `ASSIGNMENT_ENV` names. Provides: `agentValue` and friends.
 */
import { readFileSync } from "node:fs";
import { ARCHITECT_PLAN_ENV } from "../plan/architect.ts";
import { ORCHESTRATOR_PLAN_ENV, ORCHESTRATOR_QUESTION_TASK_ENV, ORCHESTRATOR_WAVE_ENV, ORCHESTRATOR_WORKTREE_ENV } from "../wave/orchestrator.ts";
import { REVIEW_DIFF_ENV } from "../task/reviewer.ts";
import { REVIEW_BROWSER_SESSION_VALUE, REVIEW_PREVIEW_URL_VALUE, REVIEW_SCREENSHOTS_VALUE } from "../task/review-browser.ts";
import { AGENT_ROLE_ENV, ROLES } from "../agents/agent-roles.ts";
import { TASK_SESSION_ENV } from "../task/session-inbox.ts";
import { SCOUT_COMMIT_ENV, SCOUT_DIR_ENV, SCOUT_ID_ENV, SCOUT_MAP_STORE_ENV } from "../agents/scouts.ts";
import { TASK_WAVE_ENV } from "../task/launch.ts";

/** Set only in the environment of a host's pi (and by an agent call): the absolute path of the assignment file. */
export const ASSIGNMENT_ENV = "FACTORY_PI_SLOT_ASSIGNMENT";

/** A wave reviewer's wave, task and plan store (`reviewer-tool.ts`). */
export const REVIEW_WAVE_ENV = "FACTORY_REVIEW_WAVE";
export const REVIEW_TASK_ENV = "FACTORY_REVIEW_TASK";
export const REVIEW_PLAN_ENV = ROLES.reviewer.planValue;

/** Every variable name an agent's tools or hooks read as an agent value. */
export const AGENT_VALUE_NAMES: readonly string[] = [
  AGENT_ROLE_ENV,
  TASK_SESSION_ENV,
  TASK_WAVE_ENV,
  "FACTORY_TASK_LOCK",
  "PI_SESSION_ID",
  "FACTORY_BASE",
  ORCHESTRATOR_PLAN_ENV,
  ORCHESTRATOR_WAVE_ENV,
  ORCHESTRATOR_QUESTION_TASK_ENV,
  ORCHESTRATOR_WORKTREE_ENV,
  ARCHITECT_PLAN_ENV,
  REVIEW_WAVE_ENV,
  REVIEW_TASK_ENV,
  REVIEW_PLAN_ENV,
  REVIEW_DIFF_ENV,
  REVIEW_PREVIEW_URL_VALUE,
  REVIEW_BROWSER_SESSION_VALUE,
  REVIEW_SCREENSHOTS_VALUE,
  SCOUT_ID_ENV,
  SCOUT_DIR_ENV,
  SCOUT_MAP_STORE_ENV,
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
  if (!path) return undefined;
  return readAssignment(path)?.values[name];
}

/** Whether this pi runs a scout: a scout starts no scout. */
export function isScoutPi(): boolean {
  return agentValue(SCOUT_ID_ENV) !== undefined;
}

/** Every current value, for the environment of a child process. */
export function agentValues(): Record<string, string> {
  const path = process.env[ASSIGNMENT_ENV];
  if (!path) return {};
  return { ...readAssignment(path)?.values };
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
  return ASSIGNMENT_ENV in process.env;
}
