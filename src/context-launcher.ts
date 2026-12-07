/**
 * The one home of every role's initial context: the ordered parts of its system prompt and of its first message.
 * - A launcher gathers inputs (data, or a section body rendered from data) and calls `compose`; the order of the parts
 *   and their headings live in `CONTEXTS`
 * - Placeholders (`{{log.schema}}`, memory-store's log) are filled only with `inputs.repo`, and only in the system prompt's
 *   fragments and the `rolePrompt` input: never in a file, the map, another input or the first message
 * - The map parts come from the `repo-map` package: `moduleMapInputs` and `mapPart` compose them for a directory
 * - Imports only `node:`, plain modules and packages: the scout runner and the coder's Pi load it
 * - Each role's declaration also holds its tools and `factory` actions (`roleTools`); role-settings and core only as types
 */
import { existsSync, readFileSync } from "node:fs";
import { appendFile, mkdir, readdir } from "node:fs/promises";
import { basename, join } from "node:path";
import * as prompts from "./prompts.ts";
import type { AgentRole } from "./role-settings.ts";
import type { ActionName } from "./core.ts";
import { readJsonl } from "./util.ts";
// Registers the brainstorm logs, which the role prompts' placeholders name.
import "./brainstorm.ts";
import { primaryCheckout } from "./git.ts";
import { runCommand } from "./run.ts";
import { loadSettings, resolveSettings } from "./settings.ts";
import { mapFacts, mapListing, mapPathOrNull, readMap, readModuleMap, renderMap, repoStoreName, staleEntries, staleFacts, type MapFile } from "repo-map";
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
  PROMPT_STALE_AREA,
  PROMPT_TASKS,
  SCOUT_BRIEF_INSTRUCTION,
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
  | "moduleMap"
  | "mapListing"
  | "mapFiles"
  | "staleArea"
  | "paths"
  | "concern"
  | "questions";

export type ContextPart =
  | string
  | { file: readonly string[]; heading?: string; otherwise?: ContextPart }
  | { input: ContextInput; heading?: string };

type RoleContext = { system: readonly ContextPart[]; first: readonly ContextPart[]; tools: RoleTools };

export type ContextInputs = { root: string; repo?: string } & Partial<Record<ContextInput, string>>;

/** A role that sees tools: an agent role, or the user's own pi. */
export type ToolRole = AgentRole | "supervisor";

/**
 * - `actions`: the `factory` tool's actions the role may call; "every-action" = every action of ACTIONS with a view
 * - `factoryTools`: tools of factory extensions the role sees; holds "factory" exactly when it has actions
 * - `otherTools`: tools of pi and other extensions; "every-loaded" = every loaded non-factory, non-hidden tool
 */
export interface RoleTools {
  actions: readonly ActionName[] | "every-action";
  factoryTools: readonly string[];
  otherTools: readonly string[] | "every-loaded";
}

const REPOSITORY_RULES: ContextPart = { file: ["AGENTS.md", "CLAUDE.md"], heading: "## The repository's rules ({file})" };
const MAP: ContextPart = { input: "map", heading: "## The repository's map" };
const MODULE_MAP: ContextPart = { input: "moduleMap", heading: "## The module map" };
const MAP_LISTING: ContextPart = { input: "mapListing", heading: PROMPT_MAP_LISTING };
const MAP_FILES: ContextPart = { input: "mapFiles", heading: "## The map files of your work" };
const STALE_AREA: ContextPart = { input: "staleArea", heading: PROMPT_STALE_AREA };
const MODULE_MAP_PART: readonly ContextPart[] = [MODULE_MAP, MAP_LISTING, MAP_FILES];
const ROLE_PROMPT: ContextPart = { input: "rolePrompt" };

const TASK_FIRST: readonly ContextPart[] = [...MODULE_MAP_PART, { input: "contracts" }, { input: "request", heading: "## Your task" }, CODER_REQUEST_LINE];
const TASK_REVIEWER_SYSTEM: readonly ContextPart[] = [PROMPT_CORE, PROMPT_AGENT_COMMUNICATION, PROMPT_CODE_QUALITY, PROMPT_DOCUMENTATION, PROMPT_REVIEWER, ROLE_PROMPT, REPOSITORY_RULES];
const REVIEWER_SYSTEM: readonly ContextPart[] = [...TASK_REVIEWER_SYSTEM, ...MODULE_MAP_PART];

export const LENS_READING_TOOLS = ["symbol_search", "module_report", "read_symbol", "read_enclosing", "project_report"] as const;
const READING_TOOLS = ["read", "grep", "find", "ls", ...LENS_READING_TOOLS];
const READING_AND_BASH_TOOLS = [...READING_TOOLS, "bash"];
// A user extension's tool stays visible to the roles that edit files
const EDITING_TOOLS: RoleTools = {
  actions: ["help", "tasks.list", "tasks.get", "tasks.diff", "waves.get"],
  factoryTools: ["factory", "feedback", "map_read", "map_write", "factory_ask_supervisor", "factory_note"],
  otherTools: "every-loaded",
};
const REVIEWER_TOOLS: RoleTools = {
  actions: [],
  factoryTools: ["read_diff", "scout", "feedback", "notify_supervisor", "start_fix", "submit_verdict"],
  otherTools: READING_AND_BASH_TOOLS,
};

const CONTEXTS: Record<ContextRole, RoleContext> = {
  // The repository's coder role prompt reaches coder and documenter as Pi's `factory_role` section (pi/index.ts), not from here.
  coder: {
    system: [PROMPT_CORE, PROMPT_AGENT_COMMUNICATION, PROMPT_CODE_QUALITY, PROMPT_DOCUMENTATION, PROMPT_CODER, REPOSITORY_RULES],
    first: TASK_FIRST,
    tools: EDITING_TOOLS,
  },
  documenter: {
    system: [PROMPT_CORE, PROMPT_AGENT_COMMUNICATION, PROMPT_DOCUMENTATION, PROMPT_DOCUMENTER, REPOSITORY_RULES],
    first: TASK_FIRST,
    tools: EDITING_TOOLS,
  },
  "fast-coder": { system: [PROMPT_CORE, PROMPT_CODE_QUALITY, PROMPT_FAST_LANE, REPOSITORY_RULES], first: TASK_FIRST, tools: EDITING_TOOLS },
  "fast-documenter": { system: [PROMPT_CORE, PROMPT_DOCUMENTATION, PROMPT_FAST_LANE, REPOSITORY_RULES], first: TASK_FIRST, tools: EDITING_TOOLS },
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
    tools: REVIEWER_TOOLS,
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
    tools: REVIEWER_TOOLS,
  },
  "task-reviewer": {
    system: TASK_REVIEWER_SYSTEM,
    first: [{ input: "instruction" }, { input: "gates" }],
    tools: { actions: [], factoryTools: ["read_diff", "submit_verdict"], otherTools: READING_AND_BASH_TOOLS },
  },
  orchestrator: {
    system: [PROMPT_CORE, PROMPT_AGENT_COMMUNICATION, PROMPT_CODE_QUALITY, PROMPT_ORCHESTRATOR, PROMPT_TASKS, ROLE_PROMPT, REPOSITORY_RULES, ...MODULE_MAP_PART, STALE_AREA],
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
    tools: {
      actions: [],
      factoryTools: [
        "scout", "feedback", "contract_write", "map_read", "map_write", "map_retire", "module_map_write",
        "add_task", "change_task", "retry_task", "message_task", "order_wave", "ask_supervisor", "orchestration_done",
      ],
      otherTools: READING_AND_BASH_TOOLS,
    },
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
    // brainstorm is loaded only when the repository has a brainstorm store
    tools: { actions: [], factoryTools: ["scout", "map_read", "map_move", "map_retire", "plan_done", "brainstorm"], otherTools: READING_TOOLS },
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
    tools: { actions: [], factoryTools: ["map_read", "contract_write", "architect_done"], otherTools: READING_TOOLS },
  },
  scout: {
    system: [PROMPT_CORE, PROMPT_AGENT_COMMUNICATION, PROMPT_DOCUMENTATION, REPOSITORY_RULES],
    first: [
      PROMPT_SCOUT,
      MODULE_MAP,
      MAP_LISTING,
      STALE_AREA,
      { input: "paths" },
      { input: "concern", heading: "## Concern" },
      { input: "questions", heading: "## Questions" },
      SCOUT_BRIEF_INSTRUCTION,
    ],
    tools: { actions: [], factoryTools: ["git", "map_read", "map_write", "map_retire", "module_map_write"], otherTools: READING_TOOLS },
  },
};

/** The user's own pi: it loads the plugin directly, without the visibility filter. */
export const SUPERVISOR_TOOLS: RoleTools = { actions: "every-action", factoryTools: ["factory", "scout", "brainstorm"], otherTools: "every-loaded" };

/** The tools and `factory` actions a role may use. */
export function roleTools(role: ToolRole): RoleTools {
  if (role === "supervisor") return SUPERVISOR_TOOLS;
  const context = (CONTEXTS as Partial<Record<string, RoleContext>>)[role];
  if (context === undefined) throw new Error(`No tool role: ${String(role)}`);
  return context.tools;
}

const withHeading = (heading: string | undefined, body: string): string => (heading === undefined ? body : `${heading}\n\n${body}`);

/** Estimated characters per token: a part's token count is an estimate, no tokenizer runs. */
const CHARS_PER_TOKEN = 4;

/** One rendered part of an agent's first context, as the agent got it. */
export type ContextPartRecord = { name: string; source: string; stable: boolean; chars: number; tokens: number; text: string };

export function contextPart(name: string, source: string, stable: boolean, text: string): ContextPartRecord {
  return { name, source, stable, chars: text.length, tokens: Math.ceil(text.length / CHARS_PER_TOKEN), text };
}

const PROMPTS_SOURCE = "src/prompts.ts";

/** The export name of the fragment `text` in src/prompts.ts. */
function fragmentName(text: string): string {
  const entry = Object.entries(prompts).find(([, value]) => value === text);
  if (entry === undefined) throw new Error(`Context fragment is no string export of ${PROMPTS_SOURCE}: ${text.slice(0, 60)}`);
  return entry[0];
}

/** A part's record, null when omitted; `fill` fills a fragment's placeholders (identity when not filled). */
async function renderPart(part: ContextPart, inputs: ContextInputs, stable: boolean, fill: (text: string) => Promise<string>): Promise<ContextPartRecord | null> {
  if (typeof part === "string") return part === "" ? null : contextPart(fragmentName(part), PROMPTS_SOURCE, stable, await fill(part));
  if ("input" in part) {
    const value = inputs[part.input] ?? "";
    if (value === "") return null;
    const text = withHeading(part.heading, part.input === "rolePrompt" ? await fill(value) : value);
    return contextPart(part.input, "input", stable, text);
  }
  const path = part.file.map((name) => join(inputs.root, name)).find((candidate) => existsSync(candidate));
  if (path === undefined) return part.otherwise === undefined ? null : renderPart(part.otherwise, inputs, stable, fill);
  const heading = part.heading?.replace("{file}", basename(path));
  return contextPart(basename(path), path, stable, withHeading(heading, readFileSync(path, "utf8").trim()));
}

async function renderParts(parts: readonly ContextPart[], inputs: ContextInputs, stable: boolean, fill: (text: string) => Promise<string>): Promise<ContextPartRecord[]> {
  const records = await Promise.all(parts.map((part) => renderPart(part, inputs, stable, fill)));
  return records.filter((record) => record !== null && record.text !== "") as ContextPartRecord[];
}

const joinTexts = (parts: readonly ContextPartRecord[]): string => parts.map((part) => part.text).join("\n\n");

/** The `role`'s system prompt and first message from `inputs`, their parts, and the watch of the placeholders filled in the system prompt. */
export async function compose(role: ContextRole, inputs: ContextInputs): Promise<{ system: string; first: string; watch: DiffWatch; parts: ContextPartRecord[] }> {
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
  const context = CONTEXTS[role];
  const keep = async (text: string): Promise<string> => text;
  const systemParts = await renderParts(context.system, inputs, true, fill);
  const firstParts = await renderParts(context.first, inputs, false, keep);
  return { system: joinTexts(systemParts), first: joinTexts(firstParts), watch, parts: [...systemParts, ...firstParts] };
}

/** A line of an agent session's context record: a launch opens, `parts` adds to it, `first_answer` gives its first request's cache share. */
export type ContextEntry =
  | { type: "launch"; at: string; role: AgentRole; parts: ContextPartRecord[] }
  | { type: "parts"; parts: ContextPartRecord[] }
  | { type: "first_answer"; cacheShare: number | null };

/** One launch of an agent session with its parts; `cacheShare` null until answered or without input tokens. */
export type AgentContext = { role: AgentRole; at: string; parts: ContextPartRecord[]; cacheShare: number | null };

/** An agent's Pi session: its folder and session id. */
export type AgentSession = { dir: string; id: string };

// A subfolder: a `.jsonl` beside the session files would be found as a session.
const contextsDir = (dir: string): string => join(dir, "contexts");
const contextFile = (session: AgentSession): string => join(contextsDir(session.dir), `${session.id}.jsonl`);

/** Appends `entry` to the session's context record; append only, since launcher and plugin write from different processes. */
export async function recordContext(session: AgentSession, entry: ContextEntry): Promise<void> {
  await mkdir(contextsDir(session.dir), { recursive: true });
  await appendFile(contextFile(session), `${JSON.stringify(entry)}\n`);
}

/** The session's launches in file order; lines before any launch are skipped. */
export async function readAgentContexts(session: AgentSession): Promise<AgentContext[]> {
  const contexts: AgentContext[] = [];
  const answered = new Set<AgentContext>();
  for (const entry of await readJsonl<ContextEntry>(contextFile(session))) {
    if (entry.type === "launch") {
      contexts.push({ role: entry.role, at: entry.at, parts: [...entry.parts], cacheShare: null });
      continue;
    }
    const latest = contexts.at(-1);
    if (latest === undefined) continue;
    if (entry.type === "parts") latest.parts.push(...entry.parts);
    else if (!answered.has(latest)) {
      latest.cacheShare = entry.cacheShare;
      answered.add(latest);
    }
  }
  return contexts;
}

/** The launches of every session recorded in `dir`, ordered by `at`; [] without records. */
export async function readDirContexts(dir: string): Promise<AgentContext[]> {
  const files = await readdir(contextsDir(dir)).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
  const sessionIds = files.filter((file) => file.endsWith(".jsonl")).map((file) => file.slice(0, -".jsonl".length));
  const perSession = await Promise.all(sessionIds.map((id) => readAgentContexts({ dir, id })));
  return perSession.flat().sort((left, right) => left.at.localeCompare(right.at));
}

/** The map parts of a module map context; `staleArea` is "" without an area. */
export type MapInputs = { moduleMap: string; mapListing: string; mapFiles: string; staleArea: string };

/** The `named` files of `files` whole, in the order of `named`, a path that is no map file named as missing; "" for none. */
function namedFilesWhole(files: readonly MapFile[], named: readonly string[]): string {
  const parts = named.map((path) => {
    const file = files.find((candidate) => candidate.path === (mapPathOrNull(path) ?? path));
    return file === undefined ? `### ${path} (missing from the map)` : mapFacts([file]);
  });
  return parts.join("\n\n");
}

/** The map of `dir`'s repository, stale-marked against `tip` (default HEAD of `dir`). */
async function mapFilesOf(dir: string, tip: string | undefined): Promise<MapFile[]> {
  return readMap(await repoStoreName(dir), dir, { tip });
}

/** Every file the facts of `files` cite, with each folder above it as `<dir>/`. */
function citedModulePaths(files: readonly MapFile[]): Set<string> {
  const paths = new Set<string>();
  for (const cite of files.flatMap((file) => file.facts.flatMap((fact) => fact.cites))) {
    const parts = cite.replace(/^\.\//, "").split("/");
    paths.add(parts.join("/"));
    for (let depth = 1; depth < parts.length; depth++) paths.add(`${parts.slice(0, depth).join("/")}/`);
  }
  return paths;
}

/** The stale module-map entries and stale facts of the map files `area` (contract map-composition: stale-area); "" when none. */
async function staleAreaOf(dir: string, files: readonly MapFile[], area: readonly string[]): Promise<string> {
  const areaPaths = new Set(area.map((path) => mapPathOrNull(path) ?? path));
  const areaFiles = files.filter((file) => areaPaths.has(file.path));
  const modulePaths = citedModulePaths(areaFiles);
  const entries = (await staleEntries(dir)).filter((entry) => modulePaths.has(entry.path));
  const entryLines = entries.map((entry) => `- ${entry.path}: ${entry.reason}`);
  const factLines = staleFacts(areaFiles).map((fact) => `- ${fact.path} [${fact.id}]: ${fact.reason}`);
  return [...entryLines, ...factLines].join("\n");
}

/** The module map, the map's listing, the `named` files whole and what is stale in `area` of `dir`'s repository (contract map-composition: inputs). */
export async function moduleMapInputs(dir: string, map: { named: readonly string[]; area?: readonly string[]; tip?: string }): Promise<MapInputs> {
  const files = await mapFilesOf(dir, map.tip);
  return {
    moduleMap: await readModuleMap(dir),
    mapListing: mapListing(files) || "(empty)",
    mapFiles: namedFilesWhole(files, map.named),
    staleArea: map.area === undefined ? "" : await staleAreaOf(dir, files, map.area),
  };
}

const OVER_LIMIT_LINE = "The map is over its size limit: read a file's facts with map_read.";

/**
 * The map as an agent's context, the body under the one heading the context declarations give it.
 * - Within the repository's `maxMapChars`: the rendered map (current facts only)
 * - Over it: the `named` files whole (a missing one named), then the listing of the others
 */
export async function mapPart(dir: string, named: readonly string[], tip?: string): Promise<string> {
  const files = await mapFilesOf(dir, tip);
  const rendered = renderMap(files);
  const { primary } = await primaryCheckout(runCommand, dir);
  const { maxMapChars } = resolveSettings([await loadSettings(primary)]);
  if (rendered.length <= maxMapChars) return rendered;
  const namedPaths = new Set(named.map((path) => mapPathOrNull(path) ?? path));
  const otherFiles = files.filter((file) => !namedPaths.has(file.path));
  const namedPart = namedFilesWhole(files, named);
  return [OVER_LIMIT_LINE, ...(namedPart === "" ? [] : [namedPart]), mapListing(otherFiles) || "(empty)"].join("\n\n");
}
