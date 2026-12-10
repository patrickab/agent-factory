/**
 * Prints a markdown report of the size of every tool the factory registers, per agent role and for the supervisor.
 * - Size of a tool = characters of `name` + `description` + `JSON.stringify(parameters)`
 * - Enumerates through a stand-in pi, no model; runs in a temp HOME, agent dir and repo it removes at the end
 * - `brainstorm` is left out: it registers only with a brainstorm store or a marked session
 * Run: `bun scripts/tool-sizes.ts`; the report goes to stdout, no file is written (redirect it to keep one)
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

interface RegisteredTool {
  name: string;
  description?: string;
  parameters?: unknown;
}

interface ToolSize {
  name: string;
  chars: number | null;
}

interface RoleReport {
  role: string;
  tools: ToolSize[];
}

type Handler = (event: unknown, ctx: unknown) => unknown;

const EXCLUDED_TOOL = "brainstorm";

const scratch = realpathSync(mkdtempSync(join(tmpdir(), "factory-tool-sizes-")));
const repo = join(scratch, "repo");
const assignmentFile = join(scratch, "assignment.json");
mkdirSync(join(scratch, "agent", "factory"), { recursive: true });
mkdirSync(repo);
execFileSync("git", ["init", "-q", repo]);
// Set before the factory modules load: some read the home at import.
Object.assign(process.env, { HOME: scratch, PI_CODING_AGENT_DIR: join(scratch, "agent") });
delete process.env.FACTORY_PI_SLOT_ASSIGNMENT;

function sizeOf(tool: RegisteredTool): number {
  return tool.name.length + (tool.description ?? "").length + JSON.stringify(tool.parameters ?? {}).length;
}

/** A stand-in pi: keeps registered tools by name, runs handlers on `fire`. */
function standInPi() {
  const tools = new Map<string, RegisteredTool>();
  const handlers = new Map<string, Handler[]>();
  const noop = () => {};
  const pi = {
    registerTool: (tool: RegisteredTool) => tools.set(tool.name, tool),
    on: (event: string, handler: Handler) => handlers.set(event, [...(handlers.get(event) ?? []), handler]),
    getAllTools: () => [...tools.values()],
    setActiveTools: noop,
    registerCommand: noop,
    registerMessageRenderer: noop,
    registerShortcut: noop,
  };
  const ctx = { cwd: repo, mode: "rpc", sessionManager: { getBranch: () => [], getSessionId: () => "session", getEntries: () => [] }, ui: { setWidget: noop, setStatus: noop } };
  const fire = async (event: string) => {
    for (const handler of handlers.get(event) ?? []) await handler({ reason: "startup" }, ctx);
  };
  // SAFETY: the factory's extensions call only the members this stand-in defines.
  return { api: pi as unknown as ExtensionAPI, tools, fire };
}

function measure(names: readonly string[], tools: Map<string, RegisteredTool>): ToolSize[] {
  return names
    .filter((name) => name !== EXCLUDED_TOOL)
    .map((name) => {
      const tool = tools.get(name);
      return { name, chars: tool === undefined ? null : sizeOf(tool) };
    });
}

/** The agent values each role's launcher gives, enough for its registrations. */
function launcherValues(role: string): Record<string, string> {
  switch (role) {
    case "coder":
    case "documenter":
      return { FACTORY_TASK_SESSION: "1" };
    case "orchestrator":
      return { FACTORY_ORCHESTRATOR_PLAN: "plan", FACTORY_ORCHESTRATOR_WAVE: "wave", FACTORY_ORCHESTRATOR_WORKTREE: repo };
    case "architect":
      return { FACTORY_ARCHITECT_PLAN: "plan" };
    case "reviewer":
      return { FACTORY_REVIEW_WAVE: "wave" };
    case "task-reviewer":
      return { FACTORY_REVIEW_WAVE: "wave", FACTORY_REVIEW_TASK: "task" };
    case "scout":
      return { FACTORY_SCOUT_ID: "scout", FACTORY_SCOUT_DIR: repo, FACTORY_SCOUT_MAP_STORE: join(scratch, "store"), FACTORY_SCOUT_COMMIT: "HEAD" };
    default:
      throw new Error(`no launcher values for role ${role}`);
  }
}

function assign(role: string): void {
  const values = { ...launcherValues(role), FACTORY_AGENT_ROLE: role };
  writeFileSync(assignmentFile, JSON.stringify({ role, systemPrompt: `prompt of the ${role}`, values, startedAt: Date.now() }));
}

async function measureRoles(): Promise<RoleReport[]> {
  const { AGENT_ROLES, VISIBILITY_TOOL, visibleTools } = await import("../src/agents/agent-roles.ts");
  const { ASSIGNMENT_ENV } = await import("../src/pi/agent-values.ts");
  process.env[ASSIGNMENT_ENV] = assignmentFile;
  const { default: factoryAgent } = await import("../src/pi/factory-agent.ts");
  const pi = standInPi();
  await factoryAgent(pi.api);
  const reports: RoleReport[] = [];
  for (const role of AGENT_ROLES) {
    assign(role);
    await pi.fire("session_start");
    const loadedNames = [...pi.tools.keys()].filter((name) => name !== VISIBILITY_TOOL);
    reports.push({ role, tools: measure([...visibleTools(role, loadedNames), VISIBILITY_TOOL], pi.tools) });
  }
  delete process.env[ASSIGNMENT_ENV];
  return reports;
}

async function measureSupervisor(): Promise<RoleReport> {
  const { default: plugin } = await import("../src/pi/index.ts");
  const pi = standInPi();
  await plugin(pi.api);
  await pi.fire("session_start");
  return { role: "supervisor", tools: measure([...pi.tools.keys()], pi.tools) };
}

async function measureFactoryTool(): Promise<RoleReport[]> {
  const { factoryToolDescription, factoryToolParameters, offeredActions } = await import("../src/actions/factory-tool.ts");
  const factoryTool = (role: "coder" | "supervisor") => {
    const actions = offeredActions(role);
    return sizeOf({ name: "factory", description: factoryToolDescription(actions), parameters: factoryToolParameters(actions) });
  };
  return [
    { role: "factory (task session)", tools: [{ name: "factory", chars: factoryTool("coder") }] },
    { role: "factory (not a task session)", tools: [{ name: "factory", chars: factoryTool("supervisor") }] },
  ];
}

const total = (report: RoleReport) => report.tools.reduce((sum, tool) => sum + (tool.chars ?? 0), 0);

function render(reports: RoleReport[]): string {
  const lines = [
    "# Tool sizes",
    "",
    "Characters of `name` + `description` + `JSON.stringify(parameters)` of every tool the factory registers, per role; printed by `bun scripts/tool-sizes.ts`.",
    "",
    "## Totals",
    "",
    "| role | tools | chars |",
    "| --- | --- | --- |",
  ];
  for (const report of reports) lines.push(`| ${report.role} | ${report.tools.filter((tool) => tool.chars !== null).length} | ${total(report)} |`);
  for (const report of reports) {
    lines.push("", `## ${report.role}`, "", "| tool | chars |", "| --- | --- |");
    for (const tool of report.tools) lines.push(`| ${tool.name} | ${tool.chars ?? "not measured"} |`);
  }
  lines.push("", `Note: \`${EXCLUDED_TOOL}\` is excluded everywhere: it registers only with a brainstorm store or a marked session.`);
  lines.push("Note: \"not measured\" = a visible tool the factory does not register (pi built-ins, pi-lens, other extensions).");
  return lines.join("\n");
}

try {
  const reports = [...(await measureRoles()), await measureSupervisor(), ...(await measureFactoryTool())];
  console.log(render(reports));
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
process.exit(0);
