/**
 * The one home of every role's initial context: the ordered parts of its system prompt and of its first message.
 * - A launcher gathers inputs (data, or a section body rendered from data) and calls `compose`; the order of the parts
 *   and their headings live in `CONTEXTS`
 * - The map parts come from the `repo-map` package: `taskMap` (a task's directories and their parents' overviews) or
 *   `goalMap` (the root page, a bounded module map and the pages a goal names); a map that cannot be read never fails a launch
 * - Imports only `node:`, plain modules and packages: the scout runner and the coder's Pi load it
 * - Each role's declaration also holds its tools and `factory` actions (`roleTools`); role-settings and core only as types
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import { appendFile, mkdir, readdir } from "node:fs/promises";
import { basename, join, posix } from "node:path";
import * as prompts from "./prompts.ts";
import type { AgentRole } from "./role-settings.ts";
import type { TaskLane } from "./task-shape.ts";
import type { ActionName } from "./core.ts";
import { errorText, readJsonl } from "./util.ts";
import { headCommit, readModuleMap, renderPage, repoStoreName, type DirectoryPath, type Page } from "repo-map";
import { pageOrNull } from "./map-gaps.ts";
import { overviewState, type MapUse, type OverviewState } from "./map-use.ts";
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
  PROMPT_ORCHESTRATOR,
  PROMPT_READ_ONLY_SHELL,
  PROMPT_REVIEWER,
  PROMPT_SCOUT,
  PROMPT_TASKS,
  SCOUT_BRIEF_INSTRUCTION,
} from "./prompts.ts";

/** One launch context: a role, or a role's message kind where its first message differs. */
export type ContextRole =
  | "coder"
  | "documenter"
  | "reviewer"
  | "reviewer-fit"
  | "task-reviewer"
  | "orchestrator"
  | "architect"
  | "scout";

/** The named inputs a launcher supplies. */
export type ContextInput =
  | "rolePrompt"
  | "contracts"
  | "request"
  | "header"
  | "planDocument"
  | "earlierContracts"
  | "ownContracts"
  | "goal"
  | "specifications"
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
  | "overviews"
  | "rootPage"
  | "pages"
  | "paths"
  | "concern"
  | "questions"
  | "budget";

export type ContextPart =
  | string
  | { file: readonly string[]; heading?: string; otherwise?: ContextPart }
  | { input: ContextInput; heading?: string };

/** `fastSystem`: the system prompt of a fast-lane task, for the roles a task runs as. */
type RoleContext = { system: readonly ContextPart[]; fastSystem?: readonly ContextPart[]; first: readonly ContextPart[]; tools: RoleTools };

export type ContextInputs = { root: string; lane?: TaskLane } & Partial<Record<ContextInput, string>>;

/** A role that sees tools: an agent role, or the user's own pi. */
export type ToolRole = AgentRole | "supervisor";

/**
 * - `actions`: the `factory` tool's actions the role may call
 * - `factoryTools`: tools of factory extensions the role sees; holds "factory" exactly when it has actions
 * - `otherTools`: tools of pi and other extensions; "every-loaded" = every loaded non-factory, non-hidden tool
 */
export interface RoleTools {
  actions: readonly ActionName[];
  factoryTools: readonly string[];
  otherTools: readonly string[] | "every-loaded";
}

const REPOSITORY_RULES: ContextPart = { file: ["AGENTS.md", "CLAUDE.md"], heading: "## The repository's rules ({file})" };
const MODULE_MAP: ContextPart = { input: "moduleMap", heading: "## The module map" };
const OVERVIEWS: ContextPart = { input: "overviews", heading: "## The overviews of your directories and their parents" };
const ROOT_PAGE: ContextPart = { input: "rootPage", heading: "## The map's root page" };
const GOAL_PAGES: ContextPart = { input: "pages", heading: "## The map pages of the directories named" };
const ROLE_PROMPT: ContextPart = { input: "rolePrompt" };

const TASK_FIRST: readonly ContextPart[] = [MODULE_MAP, OVERVIEWS, { input: "contracts" }, { input: "request", heading: "## Your task" }, CODER_REQUEST_LINE];
const REVIEWER_SYSTEM: readonly ContextPart[] = [PROMPT_CORE, PROMPT_AGENT_COMMUNICATION, PROMPT_CODE_QUALITY, PROMPT_DOCUMENTATION, PROMPT_REVIEWER, PROMPT_READ_ONLY_SHELL, ROLE_PROMPT, REPOSITORY_RULES];

export const LENS_READING_TOOLS = ["symbol_search", "module_report", "read_symbol", "read_enclosing", "project_report"] as const;
// `bash` is behind the read-only guard of these roles (`pi/read-only-bash.ts`)
const READING_AND_BASH_TOOLS = ["read", "grep", "find", "ls", "bash", ...LENS_READING_TOOLS];
// A user extension's tool stays visible to the roles that edit files
const EDITING_TOOLS: RoleTools = {
  actions: ["help", "tasks.list", "tasks.get", "tasks.diff", "waves.get"],
  factoryTools: ["factory", "feedback", "map_read", "map_write", "factory_ask_supervisor", "factory_note", "preview_claim", "preview_release"],
  otherTools: "every-loaded",
};
const REVIEWER_TOOLS: RoleTools = {
  actions: [],
  factoryTools: ["read_diff", "scout", "feedback", "notify_supervisor", "submit_verdict", "preview_claim", "preview_release"],
  otherTools: [...READING_AND_BASH_TOOLS, "agent_browser"],
};

const CONTEXTS: Record<ContextRole, RoleContext> = {
  // The repository's coder role prompt reaches coder and documenter as Pi's `factory_role` section (pi/index.ts), not from here.
  coder: {
    system: [PROMPT_CORE, PROMPT_AGENT_COMMUNICATION, PROMPT_CODE_QUALITY, PROMPT_DOCUMENTATION, PROMPT_CODER, REPOSITORY_RULES],
    fastSystem: [PROMPT_CORE, PROMPT_CODE_QUALITY, PROMPT_FAST_LANE, REPOSITORY_RULES],
    first: TASK_FIRST,
    tools: EDITING_TOOLS,
  },
  documenter: {
    system: [PROMPT_CORE, PROMPT_AGENT_COMMUNICATION, PROMPT_DOCUMENTATION, PROMPT_DOCUMENTER, REPOSITORY_RULES],
    fastSystem: [PROMPT_CORE, PROMPT_DOCUMENTATION, PROMPT_FAST_LANE, REPOSITORY_RULES],
    first: TASK_FIRST,
    tools: EDITING_TOOLS,
  },
  reviewer: {
    system: REVIEWER_SYSTEM,
    first: [
      MODULE_MAP,
      OVERVIEWS,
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
      MODULE_MAP,
      OVERVIEWS,
      { input: "contracts" },
      { input: "goal", heading: "## The wave's goal" },
      { input: "request", heading: "## The wave's request" },
      { input: "tasks", heading: "## The wave's tasks" },
      { input: "gates" },
      { input: "flaky" },
      { input: "instruction" },
    ],
    tools: REVIEWER_TOOLS,
  },
  "task-reviewer": {
    system: REVIEWER_SYSTEM,
    first: [MODULE_MAP, OVERVIEWS, { input: "instruction" }, { input: "gates" }],
    tools: { actions: [], factoryTools: ["read_diff", "submit_verdict"], otherTools: READING_AND_BASH_TOOLS },
  },
  orchestrator: {
    system: [PROMPT_CORE, PROMPT_AGENT_COMMUNICATION, PROMPT_CODE_QUALITY, PROMPT_ORCHESTRATOR, PROMPT_READ_ONLY_SHELL, PROMPT_TASKS, ROLE_PROMPT, REPOSITORY_RULES, ROOT_PAGE, MODULE_MAP],
    first: [
      { input: "planDocument", heading: "## The plan" },
      { input: "earlierContracts", heading: "## The contracts of the waves you come after" },
      { input: "ownContracts", heading: "## Your contracts" },
      { input: "header" },
      { input: "goal", heading: "## Goal" },
      GOAL_PAGES,
      { input: "specifications" },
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
        "scout", "feedback", "contract_write", "map_read", "map_write",
        "add_task", "change_task", "retry_task", "message_task", "ask_supervisor", "orchestration_done",
      ],
      otherTools: READING_AND_BASH_TOOLS,
    },
  },
  architect: {
    system: [PROMPT_CORE, PROMPT_AGENT_COMMUNICATION, PROMPT_ARCHITECT, PROMPT_READ_ONLY_SHELL, ROLE_PROMPT, REPOSITORY_RULES],
    first: [
      ROOT_PAGE,
      MODULE_MAP,
      GOAL_PAGES,
      { input: "planDocument", heading: "## The plan" },
      { input: "planContracts", heading: "## The plan's contracts" },
      { input: "header" },
      { input: "instruction" },
    ],
    tools: { actions: [], factoryTools: ["map_read", "contract_write", "architect_done"], otherTools: READING_AND_BASH_TOOLS },
  },
  scout: {
    system: [PROMPT_CORE, PROMPT_AGENT_COMMUNICATION, PROMPT_DOCUMENTATION, PROMPT_READ_ONLY_SHELL, REPOSITORY_RULES],
    first: [
      PROMPT_SCOUT,
      MODULE_MAP,
      OVERVIEWS,
      { input: "paths" },
      { input: "concern", heading: "## Concern" },
      { input: "questions", heading: "## Questions" },
      { input: "budget", heading: "## Report budget" },
      SCOUT_BRIEF_INSTRUCTION,
    ],
    tools: { actions: [], factoryTools: ["git", "map_read", "map_write"], otherTools: READING_AND_BASH_TOOLS },
  },
};

/**
 * The user's own pi: it loads the plugin directly, without the visibility filter.
 * The rest is reached by `help {about}` and the CLI; it holds every action the factory calls itself as "supervisor".
 * The `factory` tool leaves out the repair-marked ones (`offeredActions`); they stay callable.
 */
export const SUPERVISOR_TOOLS: RoleTools = {
  actions: [
    "tasks.list",
    "tasks.get",
    "tasks.diff",
    "tasks.start",
    "tasks.approve",
    "tasks.retry",
    "tasks.cancel",
    "tasks.message",
    "tasks.wait",
    "waves.start",
    "waves.add",
    "waves.get",
    "waves.list",
    "waves.retry",
    "waves.cancel",
    "waves.message",
    "brainstorm.open",
    "contracts.apply",
    "decisions.list",
    "help",
    "tasks.update",
    "waves.update",
    "plans.finish",
    "plans.get",
    "points.close",
    "plans.report",
    "scouts.start",
    "scouts.get",
  ],
  factoryTools: ["factory", "scout", "brainstorm"],
  otherTools: "every-loaded",
};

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

/** A part's record, null when omitted. */
function renderPart(part: ContextPart, inputs: ContextInputs, stable: boolean): ContextPartRecord | null {
  if (typeof part === "string") return part === "" ? null : contextPart(fragmentName(part), PROMPTS_SOURCE, stable, part);
  if ("input" in part) {
    const value = inputs[part.input] ?? "";
    if (value === "") return null;
    const text = withHeading(part.heading, value);
    return contextPart(part.input, "input", stable, text);
  }
  const path = part.file.map((name) => join(inputs.root, name)).find((candidate) => existsSync(candidate));
  if (path === undefined) return part.otherwise === undefined ? null : renderPart(part.otherwise, inputs, stable);
  const heading = part.heading?.replace("{file}", basename(path));
  return contextPart(basename(path), path, stable, withHeading(heading, readFileSync(path, "utf8").trim()));
}

function renderParts(parts: readonly ContextPart[], inputs: ContextInputs, stable: boolean): ContextPartRecord[] {
  const records = parts.map((part) => renderPart(part, inputs, stable));
  return records.filter((record) => record !== null && record.text !== "") as ContextPartRecord[];
}

const joinTexts = (parts: readonly ContextPartRecord[]): string => parts.map((part) => part.text).join("\n\n");

/** The `role`'s system prompt and first message from `inputs`, and their parts. */
export async function compose(role: ContextRole, inputs: ContextInputs): Promise<{ system: string; first: string; parts: ContextPartRecord[] }> {
  const context = CONTEXTS[role];
  const isFastLane = inputs.lane === "fast";
  const system = isFastLane ? context.fastSystem : context.system;
  if (system === undefined) throw new Error(`Role ${role} has no fast lane`);
  const systemParts = renderParts(system, inputs, true);
  const firstParts = renderParts(context.first, inputs, false);
  return { system: joinTexts(systemParts), first: joinTexts(firstParts), parts: [...systemParts, ...firstParts] };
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

export type DeliveredOverview = { directory: string; overview: OverviewState };
/** The map parts of a launch context and the overviews they hold. */
export type MapContext = { inputs: Partial<Record<ContextInput, string>>; delivered: DeliveredOverview[] };

/** The most lines of the module map `goalMap` gives; a longer one is cut by depth. */
const MAP_TREE_LINE_BUDGET = 300;
const ROOT_DIRECTORY: DirectoryPath = "";
const MODULE_MAP_INDENT = "  ";

/** The `delivered` lines of a launch context's map, for `recordMapUse`. */
export function deliveredUses(delivered: readonly DeliveredOverview[], role: AgentRole, session: string): MapUse[] {
  return delivered.map((overview) => ({ kind: "delivered", role, session, ...overview }));
}

/** Reads `dir`'s pages at one commit, each directory once; null for a directory that is none of the tree. */
async function pageReader(dir: string, commit: string | undefined): Promise<(directory: DirectoryPath) => Promise<Page | null>> {
  const options = { store: await repoStoreName(dir), commit: commit ?? (await headCommit(dir)) };
  const pages = new Map<DirectoryPath, Promise<Page | null>>();
  return (directory) => {
    if (!pages.has(directory)) pages.set(directory, pageOrNull(dir, directory, options));
    return pages.get(directory) as Promise<Page | null>;
  };
}

const parentOf = (path: string): DirectoryPath => (path.includes("/") ? posix.dirname(path) : ROOT_DIRECTORY);

const deliveredOf = (page: Page): DeliveredOverview => ({ directory: page.directory, overview: overviewState(page.overview) });

/** The map parts of a launch whose map cannot be read: the error, and where the agent reads the map. */
function unreadableMap(error: unknown): MapContext {
  return { inputs: { moduleMap: `The map could not be read (${errorText(error)}): read it with map_read.` }, delivered: [] };
}

/** `directory` and every ancestor up to the root. */
function withAncestors(directory: DirectoryPath): DirectoryPath[] {
  const directories = [directory];
  for (let current = directory; current !== ROOT_DIRECTORY; current = parentOf(current)) directories.push(parentOf(current));
  return directories;
}

/**
 * The map of a task's `paths` (repository-relative files or directories; none = the root): the module map of their
 * directories, then the overviews of those directories and every ancestor, root first.
 * - A path's directory: itself when it ends in `/` or is a directory, else its dirname; then its nearest ancestor that
 *   is a directory of the tree, so a folder the task creates counts as its existing parent
 */
export async function taskMap(dir: string, paths: readonly string[], commit?: string): Promise<MapContext> {
  try {
    const page = await pageReader(dir, commit);
    const nearestTreeDirectory = async (path: string): Promise<DirectoryPath> => {
      const trimmed = path.replace(/^\.\//, "").replace(/\/+$/, "");
      const isDirectory = path.endsWith("/") || statSync(join(dir, trimmed), { throwIfNoEntry: false })?.isDirectory() === true;
      let directory = isDirectory ? trimmed : parentOf(trimmed);
      while ((await page(directory)) === null) directory = parentOf(directory);
      return directory;
    };
    const taskDirectories = paths.length === 0 ? [ROOT_DIRECTORY] : [...new Set(await Promise.all(paths.map(nearestTreeDirectory)))];
    const overviewDirectories = [...new Set(taskDirectories.flatMap(withAncestors))].sort();
    const overviewPages = (await Promise.all(overviewDirectories.map(page))) as Page[];
    const overviews = overviewPages.map((overviewPage) => renderPage({ ...overviewPage, files: [], children: [] }));
    const moduleMap = await readModuleMap(dir, { directories: taskDirectories });
    return { inputs: { moduleMap, overviews: overviews.join("\n") }, delivered: overviewPages.map(deliveredOf) };
  } catch (error) {
    return unreadableMap(error);
  }
}

/** The depth of a module map line: its folders above. */
const lineDepth = (line: string): number => (line.length - line.trimStart().length) / MODULE_MAP_INDENT.length;

/** The module map within `MAP_TREE_LINE_BUDGET` lines: whole when it fits, else to the deepest level whose lines fit. */
function boundedModuleMap(moduleMap: string): string {
  const lines = moduleMap.split("\n").filter((line) => line !== "");
  if (lines.length <= MAP_TREE_LINE_BUDGET) return moduleMap;
  const linesDownTo = (depth: number) => lines.filter((line) => lineDepth(line) <= depth);
  let depth = 0;
  while (linesDownTo(depth + 1).length <= MAP_TREE_LINE_BUDGET) depth++;
  return linesDownTo(depth).map((line) => `${line}\n`).join("");
}

/** The path-like tokens of `goal` (a run of path characters holding a `/`), cleaned of a leading `./` and trailing punctuation. */
function goalPathTokens(goal: string): string[] {
  const tokens = goal.match(/[A-Za-z0-9._/-]+/g) ?? [];
  return tokens.filter((token) => token.includes("/")).map((token) => token.replace(/^\.\//, "").replace(/[/.,:]+$/, ""));
}

/**
 * The map of a goal: the root's page, the module map within `MAP_TREE_LINE_BUDGET` lines and the page of each
 * directory the goal names (a path token that is one, else its dirname when that is one), in order of first mention.
 */
export async function goalMap(dir: string, goal: string, commit?: string): Promise<MapContext> {
  try {
    const page = await pageReader(dir, commit);
    const rootPage = (await page(ROOT_DIRECTORY)) as Page;
    const namedPages: Page[] = [];
    for (const token of goalPathTokens(goal)) {
      const named = (await page(token)) ?? (await page(parentOf(token)));
      const isNew = named !== null && named.directory !== ROOT_DIRECTORY && !namedPages.includes(named);
      if (isNew) namedPages.push(named);
    }
    const moduleMap = boundedModuleMap(await readModuleMap(dir));
    const pages = namedPages.map(renderPage).join("\n");
    return { inputs: { rootPage: renderPage(rootPage), moduleMap, pages }, delivered: [rootPage, ...namedPages].map(deliveredOf) };
  } catch (error) {
    return unreadableMap(error);
  }
}
