/**
 * The one home of every role's initial context: the ordered parts of its system prompt and of its first message.
 * - A launcher gathers inputs (data, or a section body rendered from data) and calls `compose`; the order of the parts
 *   and their headings live in `CONTEXTS`
 * - Placeholders (`{{log.schema}}`, memory-store's log) are filled only with `inputs.repo`, and only in the system prompt's
 *   fragments and the `rolePrompt` input: never in a file, the map, another input or the first message
 * - Imports only `node:` and plain modules: the scout runner and the coder's Pi load it
 */
import { existsSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
// Registers the brainstorm logs, which the role prompts' placeholders name.
import "./brainstorm.ts";
import {
  CODER_REQUEST_LINE,
  PROMPT_AGENT_COMMUNICATION,
  PROMPT_ARCHITECT,
  PROMPT_CODE_QUALITY,
  PROMPT_CODER,
  PROMPT_CORE,
  PROMPT_DOCUMENTATION,
  PROMPT_DOCUMENTER,
  PROMPT_FAST_LANE,
  PROMPT_MAP_LISTING,
  PROMPT_ORCHESTRATOR,
  PROMPT_PLANNER,
  PROMPT_REVIEWER,
  PROMPT_SCOUT,
  PROMPT_TASKS,
} from "./prompts.ts";
import { fillPlaceholders, type DiffWatch } from "memory-store";

/** One launch context: a role, or a role's message kind where its first message differs. */
export type ContextRole =
  | "coder"
  | "documenter"
  | "fast-coder"
  | "fast-documenter"
  | "reviewer"
  | "reviewer-fit"
  | "task-reviewer"
  | "orchestrator"
  | "planner"
  | "architect"
  | "scout";

/** The named inputs a launcher supplies. */
export type ContextInput =
  | "map"
  | "rolePrompt"
  | "contracts"
  | "request"
  | "header"
  | "plan"
  | "earlierContracts"
  | "ownContracts"
  | "goal"
  | "servedGoals"
  | "why"
  | "goalBefore"
  | "tasks"
  | "running"
  | "scouts"
  | "instruction"
  | "brainstorm"
  | "startedWaves"
  | "capacity"
  | "planContracts"
  | "contractListing"
  | "followUps"
  | "gates"
  | "flaky"
  | "mapListing"
  | "mapFiles"
  | "paths"
  | "concern"
  | "questions";

export type ContextPart =
  | string
  | { file: readonly string[]; heading?: string; otherwise?: ContextPart }
  | { input: ContextInput; heading?: string };

type RoleContext = { system: readonly ContextPart[]; first: readonly ContextPart[] };

export type ContextInputs = { root: string; repo?: string } & Partial<Record<ContextInput, string>>;

const REPOSITORY_RULES: ContextPart = { file: ["AGENTS.md", "CLAUDE.md"], heading: "## The repository's rules ({file})" };
const MAP: ContextPart = { input: "map", heading: "## The repository's map" };
const MODULE_MAP: ContextPart = { file: [".docs/module-map.md"], heading: "## The module map" };
const MAP_LISTING: ContextPart = { input: "mapListing", heading: PROMPT_MAP_LISTING };
const MAP_FILES: ContextPart = { input: "mapFiles", heading: "## The map files of your work" };
const MODULE_MAP_PART: readonly ContextPart[] = [MODULE_MAP, MAP_LISTING, MAP_FILES];
const ROLE_PROMPT: ContextPart = { input: "rolePrompt" };

const TASK_FIRST: readonly ContextPart[] = [...MODULE_MAP_PART, { input: "contracts" }, { input: "request", heading: "## Your task" }, CODER_REQUEST_LINE];
const TASK_REVIEWER_SYSTEM: readonly ContextPart[] = [PROMPT_CORE, PROMPT_AGENT_COMMUNICATION, PROMPT_CODE_QUALITY, PROMPT_DOCUMENTATION, PROMPT_REVIEWER, ROLE_PROMPT, REPOSITORY_RULES];
const REVIEWER_SYSTEM: readonly ContextPart[] = [...TASK_REVIEWER_SYSTEM, ...MODULE_MAP_PART];

const CONTEXTS: Record<ContextRole, RoleContext> = {
  // The repository's coder role prompt reaches coder and documenter as Pi's `factory_role` section (pi/index.ts), not from here.
  coder: {
    system: [PROMPT_CORE, PROMPT_AGENT_COMMUNICATION, PROMPT_CODE_QUALITY, PROMPT_DOCUMENTATION, PROMPT_CODER, REPOSITORY_RULES],
    first: TASK_FIRST,
  },
  documenter: {
    system: [PROMPT_CORE, PROMPT_AGENT_COMMUNICATION, PROMPT_DOCUMENTATION, PROMPT_DOCUMENTER, REPOSITORY_RULES],
    first: TASK_FIRST,
  },
  "fast-coder": { system: [PROMPT_CORE, PROMPT_CODE_QUALITY, PROMPT_FAST_LANE, REPOSITORY_RULES], first: TASK_FIRST },
  "fast-documenter": { system: [PROMPT_CORE, PROMPT_DOCUMENTATION, PROMPT_FAST_LANE, REPOSITORY_RULES], first: TASK_FIRST },
  reviewer: {
    system: REVIEWER_SYSTEM,
    first: [
      { input: "contracts" },
      { input: "request", heading: "## The task's request" },
      { input: "followUps", heading: "## The supervisor's messages to the task (part of the task: they win over the request where they differ)" },
      { input: "gates" },
      { input: "flaky" },
      { input: "instruction" },
    ],
  },
  "reviewer-fit": {
    system: REVIEWER_SYSTEM,
    first: [
      { input: "contracts" },
      { input: "request", heading: "## The wave's request" },
      { input: "tasks", heading: "## The wave's tasks" },
      { input: "gates" },
      { input: "flaky" },
      { input: "instruction" },
    ],
  },
  "task-reviewer": { system: TASK_REVIEWER_SYSTEM, first: [{ input: "instruction" }, { input: "gates" }] },
  orchestrator: {
    system: [PROMPT_CORE, PROMPT_AGENT_COMMUNICATION, PROMPT_CODE_QUALITY, PROMPT_ORCHESTRATOR, PROMPT_TASKS, ROLE_PROMPT, REPOSITORY_RULES, ...MODULE_MAP_PART],
    first: [
      { input: "plan", heading: "## The plan" },
      { input: "earlierContracts", heading: "## The contracts of the waves you come after" },
      { input: "ownContracts", heading: "## Your contracts" },
      { input: "header" },
      { input: "goal", heading: "## Goal" },
      { input: "servedGoals" },
      { input: "why", heading: "## Why you get this turn" },
      { input: "goalBefore", heading: "## The goal before (your last finished turn was given it)" },
      { input: "tasks", heading: "## The wave's tasks" },
      { input: "running", heading: "## What runs now" },
      { input: "scouts", heading: "## The plan's scouts" },
      { input: "instruction" },
    ],
  },
  planner: {
    system: [PROMPT_CORE, PROMPT_AGENT_COMMUNICATION, PROMPT_PLANNER, PROMPT_TASKS, ROLE_PROMPT, REPOSITORY_RULES],
    first: [
      { input: "brainstorm" },
      MAP,
      { input: "plan", heading: "## The plan" },
      { input: "startedWaves", heading: "## What each started wave was given" },
      { input: "contractListing", heading: "## The plan's existing contracts" },
      { input: "header" },
      { input: "why", heading: "## Why you get this turn" },
      { input: "scouts", heading: "## The plan's scouts" },
      { input: "capacity", heading: "## Agent capacity" },
      { input: "instruction" },
    ],
  },
  architect: {
    system: [PROMPT_CORE, PROMPT_AGENT_COMMUNICATION, PROMPT_ARCHITECT, ROLE_PROMPT, REPOSITORY_RULES],
    first: [
      MAP,
      { input: "plan", heading: "## The plan" },
      { input: "planContracts", heading: "## The plan's contracts" },
      { input: "header" },
      { input: "instruction" },
    ],
  },
  scout: {
    system: [PROMPT_CORE, PROMPT_AGENT_COMMUNICATION, PROMPT_DOCUMENTATION, REPOSITORY_RULES],
    first: [
      PROMPT_SCOUT,
      MODULE_MAP,
      MAP_LISTING,
      { input: "paths" },
      { input: "concern", heading: "## Concern" },
      { input: "questions", heading: "## Questions" },
    ],
  },
};

const withHeading = (heading: string | undefined, body: string): string => (heading === undefined ? body : `${heading}\n\n${body}`);

/** A part's text, "" when omitted; `fill` fills a fragment's placeholders (identity when not filled). */
async function renderPart(part: ContextPart, inputs: ContextInputs, fill: (text: string) => Promise<string>): Promise<string> {
  if (typeof part === "string") return part === "" ? "" : fill(part);
  if ("input" in part) {
    const value = inputs[part.input] ?? "";
    if (value === "") return "";
    return withHeading(part.heading, part.input === "rolePrompt" ? await fill(value) : value);
  }
  const path = part.file.map((name) => join(inputs.root, name)).find((candidate) => existsSync(candidate));
  if (path === undefined) return part.otherwise === undefined ? "" : renderPart(part.otherwise, inputs, fill);
  const heading = part.heading?.replace("{file}", basename(path));
  return withHeading(heading, readFileSync(path, "utf8").trim());
}

async function renderParts(parts: readonly ContextPart[], inputs: ContextInputs, fill: (text: string) => Promise<string>): Promise<string> {
  const texts = await Promise.all(parts.map((part) => renderPart(part, inputs, fill)));
  return texts.filter((text) => text !== "").join("\n\n");
}

/** The `role`'s system prompt and first message from `inputs`, and the watch of the placeholders filled in the system prompt. */
export async function compose(role: ContextRole, inputs: ContextInputs): Promise<{ system: string; first: string; watch: DiffWatch }> {
  const { repo } = inputs;
  const watch: DiffWatch = { repo: repo ?? "", diffs: [], seen: {} };
  const fill = async (text: string): Promise<string> => {
    if (repo === undefined) return text;
    const filled = await fillPlaceholders(text, repo);
    const newDiffs = filled.watch.diffs.filter((diff) => !watch.diffs.some((seen) => seen.log === diff.log && seen.schema === diff.schema));
    watch.diffs.push(...newDiffs);
    Object.assign(watch.seen, filled.watch.seen);
    return filled.text;
  };
  const { system, first } = CONTEXTS[role];
  const keep = async (text: string): Promise<string> => text;
  return { system: await renderParts(system, inputs, fill), first: await renderParts(first, inputs, keep), watch };
}
