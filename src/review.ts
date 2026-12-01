/**
 * The reviewer child: a Pi that sees the diff through `read_diff` and answers only through `submit_verdict`. One
 * launch per review (`runReviewer`), for a task's own review and a wave's reviewer session; a reviewer that ends
 * without a verdict call gets one follow-up message in the same session.
 * - The reviewer has no time limit: it runs until it answers or is cancelled
 * - It has a shell but never edits: a worktree it changed is put back and its verdict is void (`failed`)
 * - A role child's run that ends on the provider's rate limit runs again after a wait (`runRoleChild`)
 * - A role child's system prompt is a file in its session dir, written when its session starts: a resumed session
 *   keeps the system prompt it started with
 */
import { access, mkdir, readdir, stat, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { git, nulList, primaryCheckout, snapshotTree, type TaskDiff } from "./git.ts";
import { compose } from "./context-launcher.ts";
import { workMap } from "./repo-map.ts";
import { runCommand, type CommandResult, type Exec } from "./run.ts";
import { agentDir } from "./settings.ts";
import { approvedFrom, type AgentLaunch, type Finding, type GateData, type ReviewData, type ReviewStatus, type Severity, type Task } from "./state.ts";
import { AGENT_HELD_ENV, slotPool, takeSlot } from "./test-slots.ts";
import { addUsage, jsonLines, NO_USAGE, piUsage, type Usage } from "./util.ts";

/** Runs again after a rate limit; the n-th wait is `firstWaitMs * 2 ** n`: about 31 minutes in all. */
export const RATE_LIMIT_RETRIES = 5;
const FIRST_RATE_LIMIT_WAIT_MS = 60_000;
const CANCEL_POLL_MS = 1000;
const RATE_LIMIT_PATTERN = /\b429\b|rate[ _-]?limit|too many requests/i;

export const VERDICT_TOOL = "submit_verdict";
export const REVIEW_DIFF_ENV = "FACTORY_REVIEW_DIFF";
/** How an earlier review's tool result reaches the reviewer's model (`pi/reviewer-tool.ts`). */
export const STUB_PREFIX = "[reviewed]";
/** The role child's system prompt in its session dir, passed by path to `--append-system-prompt`. */
const SYSTEM_PROMPT_FILE = "system-prompt.md";
const REVIEWER_TOOL_EXTENSION = join(import.meta.dirname, "pi", "reviewer-tool.ts");
const SEVERITIES: readonly Severity[] = ["blocker", "major", "minor"];
const PATCH_MAX_CHARS = 200_000;
const PATHS_MAX = 500;
/** The child's JSONL stream: the session line, the verdict call and the usage of every message. */
const REVIEWER_STDOUT_MAX_CHARS = 32_000_000;

/**
 * The patch as the reviewer gets it: every changed path first, then the patch cut at `maxChars` with a line that
 * says so. The list survives any cut, so the reviewer knows which files it has not seen.
 */
export function reviewPatch(diff: Pick<TaskDiff, "paths" | "patch">, maxChars: number): string {
  const listed = diff.paths.slice(0, PATHS_MAX).map((path) => `- ${path}`);
  if (diff.paths.length > PATHS_MAX) listed.push(`- and ${diff.paths.length - PATHS_MAX} more`);
  const header = `Changed files (${diff.paths.length}):\n${listed.join("\n")}\n\n`;
  if (diff.patch.length <= maxChars) return header + diff.patch;
  return (
    `${header}${diff.patch.slice(0, maxChars)}\n\n` +
    `[patch cut here: ${diff.patch.length - maxChars} more characters. Read the files listed at the top that the patch does not show.]\n`
  );
}

/** The file sections of a `git diff` patch with the path each names (`diff --git a/<path> b/<path>`), in order. */
function sections(patch: string): { path: string; text: string }[] {
  const parts = patch.split(/^(?=diff --git )/m).filter((part) => part !== "");
  return parts.map((text) => {
    const head = text.slice(0, text.indexOf("\n") === -1 ? text.length : text.indexOf("\n"));
    const match = / b\/(.*)$/.exec(head);
    return { path: match?.[1] ?? "", text };
  });
}

function wanted(path: string, paths: readonly string[]): boolean {
  return paths.some((want) => {
    const clean = want.replace(/^\.\//, "").replace(/\/+$/, "");
    return path === clean || path.startsWith(`${clean}/`);
  });
}

/** `read_diff`'s text of the diff file `json` (`{paths, patch}`): all of it, or only `paths` when given. */
export function readDiffText(json: string, paths?: readonly string[]): string {
  const diff = JSON.parse(json) as { paths: string[]; patch: string };
  if (diff.patch.trim() === "") return "Nothing changed since the tree you judged last.";
  if (paths === undefined || paths.length === 0) return reviewPatch(diff, PATCH_MAX_CHARS);
  const chosen = diff.paths.filter((path) => wanted(path, paths));
  const patch = sections(diff.patch)
    .filter((section) => wanted(section.path, paths))
    .map((section) => section.text)
    .join("");
  if (chosen.length === 0) return `None of ${paths.join(", ")} changed. Changed: ${diff.paths.join(", ")}`;
  return reviewPatch({ paths: chosen, patch }, PATCH_MAX_CHARS);
}

/** The request file as the reviewer gets it: the task's request, then every follow-up message of the user in order. */
export function reviewRequest(task: Pick<Task, "title" | "request">, followUps: string[]): string {
  const request = `# ${task.title}\n\n${task.request}\n`;
  if (followUps.length === 0) return request;
  const messages = followUps.map((text, index) => `### Message ${index + 1}\n\n${text}\n`);
  return `${request}\n## Follow-up messages from the user\n\n${messages.join("\n")}`;
}

/** The findings of a `submit_verdict` call, or a string that says what is wrong with `value`. */
export function parseFindings(value: unknown): Finding[] | string {
  if (!Array.isArray(value)) return "findings is not an array";
  const findings: Finding[] = [];
  for (const [index, raw] of value.entries()) {
    if (typeof raw !== "object" || raw === null) return `findings[${index}] is not an object`;
    const finding = raw as Record<string, unknown>;
    if (typeof finding.file !== "string" || finding.file === "") return `findings[${index}].file is not a string`;
    const line = finding.line ?? null;
    if (line !== null && !(typeof line === "number" && Number.isInteger(line))) return `findings[${index}].line is not an integer or null`;
    if (!SEVERITIES.includes(finding.severity as Severity)) return `findings[${index}].severity is not one of ${SEVERITIES.join(", ")}`;
    if (typeof finding.text !== "string" || finding.text === "") return `findings[${index}].text is not a string`;
    findings.push({ file: finding.file, line, severity: finding.severity as Severity, text: finding.text });
  }
  return findings;
}

export interface ReviewerOutput {
  /** Findings of the last valid `submit_verdict` call, null without one. */
  findings: Finding[] | null;
  sessionId: string | null;
  usage: Usage;
}

/** Reads the reviewer's JSONL stdout. Lines that are not JSON are skipped (a killed run ends mid-line). */
export function readReviewerOutput(stdout: string): ReviewerOutput {
  const output: ReviewerOutput = { findings: null, sessionId: null, usage: NO_USAGE };
  for (const event of jsonLines<any>(stdout)) {
    if (event.type === "session" && typeof event.id === "string") output.sessionId = event.id;
    if (event.type === "tool_execution_end" && event.toolName === VERDICT_TOOL && !event.isError) {
      const findings = parseFindings(event.result?.details?.findings);
      if (typeof findings !== "string") output.findings = findings;
    }
    if (event.type === "message_end" && event.message?.role === "assistant") output.usage = addUsage(output.usage, piUsage(event.message.usage));
  }
  return output;
}

/** The reviewer's session file `<time>_<id>.jsonl` in `dir`, null before its first run. */
export async function reviewerSession(dir: string, id: string): Promise<string | null> {
  const name = (await readdir(dir).catch(() => [] as string[])).find((entry) => entry.endsWith(`_${id}.jsonl`));
  return name === undefined ? null : join(dir, name);
}

/** Where a task outside a wave keeps its reviewer sessions, request and diff files. */
export function taskReviewsDir(sessionId: string): string {
  return join(agentDir(), "factory-reviews", sessionId);
}

/** When a reviewer last wrote a session file in `dir` (epoch ms), null before any. */
export async function lastReviewerWrite(dir: string): Promise<number | null> {
  const names = (await readdir(dir).catch(() => [] as string[])).filter((name) => name.endsWith(".jsonl"));
  const times = await Promise.all(names.map((name) => stat(join(dir, name)).then((file) => file.mtimeMs, () => 0)));
  return times.length === 0 ? null : Math.max(...times);
}

export interface ReviewerRun {
  status: ReviewStatus;
  /** Empty unless `status` is `ok`. */
  findings: Finding[];
  sessionId: string | null;
  sessionFile: string | null;
  /** The launch it ran with. */
  agent: AgentLaunch;
  usage: Usage;
  wallMs: number;
  /** What the reviewer changed in its worktree (put back, `status` failed): paths, or that HEAD moved; empty: nothing. */
  edited: string[];
}

/** A read-only role child (`pi/reviewer-tool.ts`) in a worktree it may read, not change. */
export interface RoleLaunch {
  cwd: string;
  /** The worktree it reads, compared before and after the run. */
  worktree: string;
  /** The session directory; holds the system prompt file. */
  dir: string;
  /** Resume (or create) this session; absent: a new one. */
  sessionId?: string;
  tools: string;
  /** Its tier, model and thinking level: the argv's `--model` and `--thinking`. */
  agent: AgentLaunch;
  /** The repository's own prompt for the role, after the factory's. */
  rolePrompt: string | undefined;
  /** The module map part ending the system prompt: the listing stale-marked against `commit`, the `named` files whole; absent: no map. */
  map?: { commit: string; named: readonly string[] };
  prompt: string;
  env?: Record<string, string>;
  /** The wave's or the task's log. */
  log: (text: string) => void;
  /** Ends a wait for an agent slot or a rate-limit wait early. */
  cancelled: () => boolean;
  /** Take an agent slot for each run; false: the calling process holds one (a task's own reviewer, launched from the coder's Pi). */
  takesAgentSlot: boolean;
}

export interface ReviewerLaunch extends RoleLaunch {
  /** The commit the reviewed change starts at: `FACTORY_BASE` in the reviewer's environment. */
  base: string;
  diff: Pick<TaskDiff, "paths" | "patch">;
  /** The diff file's name in `dir`, without `.diff.json`. */
  diffName: string;
}

/** The provider's rate-limit error that ended the child's run, null when its run did not end on one. */
export function rateLimitError(stdout: string): string | null {
  type MessageEnd = { type?: string; message?: { role?: string; stopReason?: string; errorMessage?: unknown } };
  let last: MessageEnd["message"] = undefined;
  for (const event of jsonLines<MessageEnd>(stdout)) if (event.type === "message_end" && event.message?.role === "assistant") last = event.message;
  if (last?.stopReason !== "error" || typeof last.errorMessage !== "string") return null;
  return RATE_LIMIT_PATTERN.test(last.errorMessage) ? last.errorMessage : null;
}

/** Sleeps `ms`, ending within a second once `cancelled()`; answers whether it slept to the end. */
async function waitUnlessCancelled(ms: number, cancelled: () => boolean): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (cancelled()) return false;
    await Bun.sleep(Math.min(CANCEL_POLL_MS, end - Date.now()));
  }
  return !cancelled();
}

type RoleRun = { child: CommandResult; edited: string[] };

/**
 * A read-only role child: its JSONL stdout and what it changed in its worktree (put back: paths, or that HEAD moved;
 * empty: nothing). No `timeoutMs`: it takes as long as its work needs; only a cancel ends it early.
 * - A run that ends on a rate limit runs again in the same session after a growing wait, holding no agent slot while
 *   it waits; after `RATE_LIMIT_RETRIES` the last run is answered as it is
 * - Null: cancelled while waiting for a slot or between runs
 */
export async function runRoleChild(exec: Exec, role: "reviewer" | "orchestrator" | "planner" | "architect", input: RoleLaunch): Promise<RoleRun | null> {
  for (let retry = 0; ; retry++) {
    const release = input.takesAgentSlot ? await takeSlot(slotPool("agent"), input.cancelled) : async () => {};
    if (release === null) return null;
    const run = await runRoleChildOnce(exec, role, input).finally(release);
    const error = rateLimitError(run.child.stdout);
    if (error === null || retry === RATE_LIMIT_RETRIES) return run;
    const waitMs = (Number(process.env.FACTORY_RATE_LIMIT_WAIT_MS) || FIRST_RATE_LIMIT_WAIT_MS) * 2 ** retry;
    input.log(`the ${role} hit a rate limit (${error}): retry ${retry + 1} of ${RATE_LIMIT_RETRIES} in ${Math.round(waitMs / 1000)}s`);
    if (!(await waitUnlessCancelled(waitMs, input.cancelled))) return null;
  }
}

/** The watch (`DiffWatch`) of a role child whose prompt names a diff placeholder; its plugin injects the diff each turn. */
export const DIFF_WATCH_ENV = "FACTORY_DIFF_WATCH";

async function runRoleChildOnce(exec: Exec, role: "reviewer" | "orchestrator" | "planner" | "architect", input: RoleLaunch): Promise<RoleRun> {
  await mkdir(input.dir, { recursive: true });
  await mkdir(input.cwd, { recursive: true });
  const argv = ["pi", "--mode", "json", "-p", "--tools", input.tools, "-ne", "-e", REVIEWER_TOOL_EXTENSION, "--no-context-files", "--no-skills", "--no-prompt-templates", "--no-themes", "--session-dir", input.dir];
  if (input.sessionId) argv.push("--session-id", input.sessionId);
  argv.push("--model", input.agent.model);
  if (input.agent.thinking !== null) argv.push("--thinking", input.agent.thinking);
  const repo = (await primaryCheckout(runCommand, input.worktree)).primary;
  const systemPromptFile = resolve(input.dir, SYSTEM_PROMPT_FILE);
  const startsSession = !input.sessionId || (await reviewerSession(input.dir, input.sessionId)) === null;
  const isFileMissing = await access(systemPromptFile).then(() => false, () => true);
  const isFileDue = startsSession || isFileMissing;
  const map = isFileDue && input.map ? await workMap(input.worktree, input.map.named, input.map.commit) : undefined;
  const context = await compose(role, { root: input.worktree, repo, rolePrompt: input.rolePrompt, mapListing: map?.listing, mapFiles: map?.named });
  if (isFileDue) await writeFile(systemPromptFile, context.system);
  argv.push("--append-system-prompt", systemPromptFile);
  argv.push(input.prompt);
  // The worktree as it starts, its own uncommitted work included (a task's change is not committed before its merge).
  // `runCommand`: what a cancel does not stop, so a changed worktree is always put back.
  const head = () => git(runCommand, input.worktree, ["rev-parse", "HEAD"]);
  const start = { head: await head(), tree: await snapshotTree(runCommand, input.worktree) };
  const watchEnv: Record<string, string> = context.watch.diffs.length > 0 ? { [DIFF_WATCH_ENV]: JSON.stringify(context.watch) } : {};
  const env = { ...input.env, ...watchEnv, [AGENT_HELD_ENV]: "1" };
  const child = await exec(argv, { cwd: input.cwd, env, maxStdoutChars: REVIEWER_STDOUT_MAX_CHARS });
  const end = { head: await head(), tree: await snapshotTree(runCommand, input.worktree) };
  const edited = nulList(await git(runCommand, input.worktree, ["diff", "--name-only", "-z", start.tree, end.tree]));
  if (end.head !== start.head) edited.push(`HEAD moved to ${end.head.slice(0, 12)}`);
  if (edited.length > 0) {
    for (const args of [["reset", "--quiet", "--hard", start.head], ["clean", "-fdq"], ["read-tree", "--reset", "-u", "HEAD", start.tree], ["reset", "--quiet"]]) await git(runCommand, input.worktree, args);
    input.log(`the ${role} changed its worktree (${edited.join(", ")}): put back, its run is void`);
  }
  return { child, edited };
}

/** One run of a reviewer child: the diff behind `read_diff`, the verdict read from its stdout. */
export async function runReviewer(exec: Exec, input: ReviewerLaunch): Promise<ReviewerRun> {
  await mkdir(input.dir, { recursive: true });
  const diffFile = join(input.dir, `${input.diffName}.diff.json`);
  await writeFile(diffFile, JSON.stringify({ paths: input.diff.paths, patch: input.diff.patch }));
  const env = { ...input.env, [REVIEW_DIFF_ENV]: diffFile, FACTORY_BASE: input.base };
  const first = await runRoleChild(exec, "reviewer", { ...input, env });
  if (first === null) return abortedRun(input);
  const firstOutput = readReviewerOutput(first.child.stdout);
  const sessionId = firstOutput.sessionId ?? input.sessionId ?? null;
  const isFollowUpDue = sessionId !== null && isVerdictMissing(first, firstOutput, input);
  const last = isFollowUpDue ? await runRoleChild(exec, "reviewer", { ...input, env, sessionId, prompt: VERDICT_FOLLOW_UP }) : first;
  if (last === null) return abortedRun(input);
  const { child, edited } = last;
  const output = isFollowUpDue ? readReviewerOutput(child.stdout) : firstOutput;
  // A killed or failed run never yields a verdict, even when a verdict call is already in the stream.
  let status: ReviewStatus = "ok";
  if (child.killed || input.cancelled()) status = "aborted";
  else if (child.exitCode !== 0 || edited.length > 0 || rateLimitError(child.stdout) !== null) status = "failed";
  else if (output.findings === null) status = "malformed";
  return {
    status,
    findings: status === "ok" ? (output.findings ?? []) : [],
    sessionId: output.sessionId,
    sessionFile: output.sessionId === null ? null : await reviewerSession(input.dir, output.sessionId),
    agent: input.agent,
    usage: isFollowUpDue ? addUsage(firstOutput.usage, output.usage) : output.usage,
    wallMs: isFollowUpDue ? first.child.durationMs + child.durationMs : child.durationMs,
    edited,
  };
}

const VERDICT_FOLLOW_UP = `You ended without calling \`${VERDICT_TOOL}\`. Call it now with your findings: a verdict written as text does not count, and an empty findings list approves.`;

/** A run that ended cleanly, edited nothing, did not end on a rate limit and gave no valid verdict call. */
function isVerdictMissing(run: RoleRun, output: ReviewerOutput, input: ReviewerLaunch): boolean {
  const isCleanEnd = !run.child.killed && !input.cancelled() && run.child.exitCode === 0 && run.edited.length === 0 && rateLimitError(run.child.stdout) === null;
  return isCleanEnd && output.findings === null;
}

function abortedRun(input: ReviewerLaunch): ReviewerRun {
  return { status: "aborted", findings: [], sessionId: null, sessionFile: null, agent: input.agent, usage: NO_USAGE, wallMs: 0, edited: [] };
}

export interface ReviewInput {
  exec: Exec;
  root: string;
  round: number;
  task: Task;
  /** The user's messages to the task after its request (`followUpMessages`): part of the task. */
  followUps: string[];
  diff: TaskDiff;
  /** The gates this round passed before the review. */
  gates: GateData[];
  agent: AgentLaunch;
  rolePrompt: string | undefined;
  /** Holds this task's reviewer sessions, request and diff files. */
  reviewsDir: string;
  cancelled: () => boolean;
}

/**
 * The prompt lines on the gates the reviewed state passed (each step's command, time and output tail, which names a
 * test step's files): the reviewer reads them instead of running them again.
 */
export function gatesSection(gates: GateData[]): string[] {
  if (gates.length === 0) return [];
  const steps = gates.flatMap((gate) => [`### ${gate.argv.join(" ")}: passed in ${Math.round(gate.durationMs / 1000)}s`, "", "```", gate.outputTail.trim(), "```", ""]);
  const once = "The tests above are not to be run again: your shell is for the code before the change, a search, or one test file to probe a suspected defect, through `factory slot -- <command>`, once.";
  return ["", "## The gates this state passed", "", ...steps, once];
}

/** A task's own review (outside a wave): a fresh reviewer on the task's request and its diff. */
export async function runReview(input: ReviewInput): Promise<ReviewData> {
  const { round, agent, reviewsDir } = input;
  const model = agent.model;
  if (input.diff.patch.trim() === "") {
    return { round, status: "no_diff", approved: false, findings: [], model, sessionFile: null, usage: NO_USAGE, wallMs: 0 };
  }
  await mkdir(reviewsDir, { recursive: true });
  // The request goes into a file: as an argument a long one would exceed the argv limit.
  const requestFile = join(reviewsDir, `round-${round}.request.md`);
  await writeFile(requestFile, reviewRequest(input.task, input.followUps));
  const { first: prompt } = await compose("task-reviewer", {
    root: input.root,
    instruction:
      `Review the change of a task. The task is in ${requestFile}: read it with the read tool; read_diff shows its diff. Its worktree is the current directory. ` +
      `Look at the surrounding code where the diff alone is not enough, then finish with ${VERDICT_TOOL}. ` +
      `Follow-up messages from the user in the task file are part of the task: a change one of them asks for is on-request.`,
    gates: gatesSection(input.gates).join("\n").trim(),
  });
  const tools = `read,grep,find,ls,bash,read_diff,${VERDICT_TOOL}`;
  const launch = { cwd: input.root, worktree: input.root, base: input.diff.base, dir: reviewsDir, tools, agent, rolePrompt: input.rolePrompt, prompt, diff: input.diff, diffName: `round-${round}` };
  // A task outside a wave: its Pi's stderr is the task's log.
  const run = await runReviewer(input.exec, { ...launch, cancelled: input.cancelled, takesAgentSlot: false, log: (text) => console.error(`review: ${text}`) });
  const { status, findings, sessionFile, usage, wallMs } = run;
  return { round, status, approved: approvedFrom(status, findings), findings, model, sessionFile, usage, wallMs };
}
