/**
 * The reviewer child: a Pi that sees the diff through `read_diff` and answers only through `submit_verdict`. One
 * launch per review (`runReviewer`), for a task's own review and a wave's reviewer session; a reviewer that ends
 * without a verdict call gets one follow-up message in the same session.
 * - The reviewer has no time limit: it runs until it answers or is cancelled
 * - It has a shell but never edits: a worktree it changed is put back and its verdict is void (`failed`)
 * - Every role child runs in a pi-slot (`withRoleSlot`) at a detached checkout, as an assignment of the slot's warm pi
 *   (`pi-slot-host.ts`); a run is its events and how it ended
 * - A role child's run that ends on the provider's rate limit runs again after a wait (`runRoleChild`)
 * - Every run appends its agent record (`agent-runs.ts`) before it starts, a rerun and the verdict follow-up included
 * - A role child's system prompt is a file in its session dir, written when its session starts: a resumed session
 *   keeps the system prompt it started with
 * - A session's cwd is its folder (`session-move.ts`), pointed at the slot it runs in: a resume in another slot keeps
 *   its prompt cache
 */
import { randomUUID } from "node:crypto";
import { access, mkdir, readdir, readFile, realpath, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { git, nulList, primaryCheckout, snapshotCommit, snapshotTree, type TaskDiff } from "../base/git.ts";
import { compose, contextPart, recordContext, taskMap, type ContextInput, type ContextPartRecord } from "./context-launcher.ts";
import { startAgent, type AgentRun, type Assignment, type PiEvent, type RunEnd } from "../pool/pi-slot-host.ts";
import { acquireSlot, lookPiSlots, type PiSlot, type SlotOwner } from "../pool/pi-slots.ts";
import type { SlotCheckout } from "../pool/pi-slots-folder.ts";
import type { AgentRole } from "./agent-roles.ts";
import { recordAgentLaunch, sessionFile, type AgentCaller } from "./agent-runs.ts";
import { runCommand, type Exec } from "../base/run.ts";
import { lastSlotDir, moveSession, sessionFolder } from "../base/session-move.ts";
import { agentDir } from "../base/settings.ts";
import type { AgentLaunch, Finding, Severity, Usage } from "../answers.ts";
import { approvedFrom, type GateData, type ReviewData, type ReviewStatus, type Task } from "../task/state.ts";
import { addUsage, cacheHitRate, FactoryError, NO_USAGE, piUsage } from "../base/util.ts";

/** Runs again after a rate limit; the n-th wait is `firstWaitMs * 2 ** n`: about 31 minutes in all. */
export const RATE_LIMIT_RETRIES = 5;
const FIRST_RATE_LIMIT_WAIT_MS = 60_000;
const CANCEL_POLL_MS = 1000;
const RATE_LIMIT_PATTERN = /\b429\b|rate[ _-]?limit|too many requests/i;

export const VERDICT_TOOL = "submit_verdict";
export const REVIEW_DIFF_ENV = "FACTORY_REVIEW_DIFF";
/** How an earlier review's tool result reaches the reviewer's model (`pi/reviewer-tool.ts`). */
export const STUB_PREFIX = "[reviewed]";
/** The role child's system prompt in its session dir: written when its session starts, the assignment's `systemPrompt`. */
const SYSTEM_PROMPT_FILE = "system-prompt.md";
const SEVERITIES: readonly Severity[] = ["blocker", "major", "minor"];
const PATCH_MAX_CHARS = 200_000;
const PATHS_MAX = 500;

/**
 * The patch as the reviewer gets it: every changed path first, then the patch cut at `maxChars`.
 * - The header list survives any cut, capped at `PATHS_MAX`
 * - A cut adds a marker naming, uncapped, the file the cut falls in (its left-out and total lines) and every later
 *   file with its section's line count, so the reviewer knows exactly what it has not seen
 */
export function reviewPatch(diff: Pick<TaskDiff, "paths" | "patch">, maxChars: number): string {
  const listed = diff.paths.slice(0, PATHS_MAX).map((path) => `- ${path}`);
  if (diff.paths.length > PATHS_MAX) listed.push(`- and ${diff.paths.length - PATHS_MAX} more`);
  const header = `Changed files (${diff.paths.length}):\n${listed.join("\n")}\n\n`;
  if (diff.patch.length <= maxChars) return header + diff.patch;
  return `${header}${diff.patch.slice(0, maxChars)}\n\n${cutMarker(diff.patch, maxChars)}`;
}

function lineCount(text: string): number {
  return text.endsWith("\n") ? text.split("\n").length - 1 : text.split("\n").length;
}

/** The marker after a patch cut at `maxChars`: what of the cut section and which later sections are left out. */
function cutMarker(patch: string, maxChars: number): string {
  const leftOut: string[] = [];
  let sectionStart = 0;
  for (const section of sections(patch)) {
    const sectionEnd = sectionStart + section.text.length;
    const totalLines = lineCount(section.text);
    if (sectionStart >= maxChars) {
      leftOut.push(`- ${section.path} (${totalLines} lines)`);
    } else if (sectionEnd > maxChars) {
      const completeLinesShown = section.text.slice(0, maxChars - sectionStart).split("\n").length - 1;
      leftOut.push(`- ${section.path} (${totalLines - completeLinesShown} of its ${totalLines} lines not shown)`);
    }
    sectionStart = sectionEnd;
  }
  return (
    `[PATCH TRUNCATED: ${patch.length - maxChars} more characters not shown.]\n` +
    `Left out of the patch:\n${leftOut.join("\n")}\n` +
    `Read these files in the worktree, or call read_diff with \`paths\` for them.\n`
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
    if (finding.unchanged !== undefined && typeof finding.unchanged !== "boolean") return `findings[${index}].unchanged is not a boolean`;
    const parsed: Finding = { file: finding.file, line, severity: finding.severity as Severity, text: finding.text };
    if (finding.unchanged === true) parsed.unchanged = true;
    findings.push(parsed);
  }
  return findings;
}

export interface ReviewerOutput {
  /** Findings of the last valid `submit_verdict` call, null without one. */
  findings: Finding[] | null;
  usage: Usage;
}

/** Reads the reviewer's run: its last valid verdict call and the usage of every message. */
export function readReviewerOutput(events: readonly PiEvent[]): ReviewerOutput {
  const output: ReviewerOutput = { findings: null, usage: NO_USAGE };
  for (const event of events as any[]) {
    if (event.type === "tool_execution_end" && event.toolName === VERDICT_TOOL && !event.isError) {
      const findings = parseFindings(event.result?.details?.findings);
      if (typeof findings !== "string") output.findings = findings;
    }
    if (event.type === "message_end" && event.message?.role === "assistant") output.usage = addUsage(output.usage, piUsage(event.message.usage));
  }
  return output;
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

/** A read-only role child (`pi/reviewer-tool.ts`) in a pi-slot it may read, not change. */
export interface RoleLaunch {
  /** Its slot, at a detached checkout; compared before and after the run. The pi's cwd is the session's folder pointed at it. */
  slot: PiSlot;
  /** The session directory; holds the system prompt file. */
  dir: string;
  /** Continue (or create) this session. */
  sessionId: string;
  /** The role whose tools and settings the child gets. */
  agentRole: AgentRole;
  /** Its agent record's handle and caller (contract agent-records). */
  handle: string;
  caller: AgentCaller;
  /** Its tier, model and thinking level. */
  agent: AgentLaunch;
  /** The repository's own prompt for the role, after the factory's. */
  rolePrompt: string | undefined;
  /** The map parts of the system prompt (`goalMap`'s), used when its file is written; absent: no map. */
  systemMap?: Partial<Record<ContextInput, string>>;
  prompt: string;
  /** The volatile parts composed for this run: of the prompt itself or of the brief it points to; absent: a plain prompt. */
  promptParts?: readonly ContextPartRecord[];
  /** The agent values its tools read. */
  values?: Record<string, string>;
  /** The wave's or the task's log. */
  log: (text: string) => void;
  /** Aborts the run, or ends a rate-limit wait early. */
  cancelled: () => boolean;
  onEvent?: (event: PiEvent) => void | Promise<void>;
}

export interface ReviewerLaunch extends RoleLaunch {
  /** The commit the reviewed change starts at: the reviewer's `FACTORY_BASE`. */
  base: string;
  diff: Pick<TaskDiff, "paths" | "patch">;
  /** The paths of the whole change under review against its base: checks a finding's `unchanged` claim. */
  changed: readonly string[];
  /** The diff file's name in `dir`, without `.diff.json`. */
  diffName: string;
}

/** The provider's rate-limit error that ended the child's run, null when its run did not end on one. */
export function rateLimitError(events: readonly PiEvent[]): string | null {
  type MessageEnd = { type?: string; message?: { role?: string; stopReason?: string; errorMessage?: unknown } };
  let last: MessageEnd["message"] = undefined;
  for (const event of events as MessageEnd[]) if (event.type === "message_end" && event.message?.role === "assistant") last = event.message;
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

/**
 * A run's events, how it ended, and what it changed in its slot (put back: paths, or that HEAD moved; empty: nothing).
 * `isSystemPromptWritten`: the run (or a rate-limited run before it) wrote the system prompt file, so the child got it.
 */
export interface RoleRun {
  events: PiEvent[];
  end: RunEnd;
  durationMs: number;
  edited: string[];
  isSystemPromptWritten: boolean;
}

export interface RoleSlotRequest {
  repo: string;
  checkout: SlotCheckout;
  owner: SlotOwner;
  /** An agent its waiting parent started: never queues for the cap. */
  child: boolean;
  /** The session the launch continues: its last slot is preferred, its folder pointed at the slot before `run`. */
  session?: { dir: string; id: string };
  cancelled: () => boolean;
}

/**
 * Runs `run` in a pi-slot leased for it, released whatever `run` does; null when cancelled while queued.
 * `run` gets the folder its prompts name and read: the request's session folder, else the slot's.
 */
export async function withRoleSlot<T>(request: RoleSlotRequest, run: (slot: PiSlot, folder: string) => Promise<T>): Promise<T | null> {
  const { session } = request;
  const prefer = session === undefined ? undefined : ((await lastSlotDir(session)) ?? undefined);
  const lease = await acquireSlot({ repo: request.repo, checkout: request.checkout, owner: request.owner, prefer, child: request.child, stop: request.cancelled });
  if (lease === null) return null;
  try {
    if (session === undefined) return await run(lease.slot, lease.slot.dir);
    await moveSession(session, await sessionFile(session), lease.slot.dir);
    return await run(lease.slot, sessionFolder(session));
  } finally {
    await lease.release();
  }
}

/**
 * A read-only role child in its pi-slot's host. No time limit: only a cancel (an abort) ends it early.
 * - A run that ends on a rate limit runs again in the same session and slot after a growing wait; after
 *   `RATE_LIMIT_RETRIES` the last run is answered as it is
 * - Null: cancelled between runs
 */
export async function runRoleChild(role: "reviewer" | "orchestrator" | "architect" | "scout", input: RoleLaunch): Promise<RoleRun | null> {
  let isSystemPromptWritten = false;
  for (let retry = 0; ; retry++) {
    const run = await runRoleChildOnce(role, input);
    isSystemPromptWritten ||= run.isSystemPromptWritten;
    const error = rateLimitError(run.events);
    if (error === null || retry === RATE_LIMIT_RETRIES) return { ...run, isSystemPromptWritten };
    const waitMs = (Number(process.env.FACTORY_RATE_LIMIT_WAIT_MS) || FIRST_RATE_LIMIT_WAIT_MS) * 2 ** retry;
    input.log(`the ${role} hit a rate limit (${error}): retry ${retry + 1} of ${RATE_LIMIT_RETRIES} in ${Math.round(waitMs / 1000)}s`);
    if (!(await waitUnlessCancelled(waitMs, input.cancelled))) return null;
  }
}

/** A composed message and its volatile parts, to record with the launch. */
export type ComposedPrompt = { text: string; parts: ContextPartRecord[] };

export const composedPrompt = (context: { first: string; parts: ContextPartRecord[] }): ComposedPrompt => ({ text: context.first, parts: context.parts.filter((part) => !part.stable) });

async function runRoleChildOnce(role: "reviewer" | "orchestrator" | "architect" | "scout", input: RoleLaunch): Promise<RoleRun> {
  const folder = input.slot.dir;
  await mkdir(input.dir, { recursive: true });
  // A branch checked out here could be moved by a merge during the run and read as the child's edit.
  const headName = await git(runCommand, folder, ["rev-parse", "--abbrev-ref", "HEAD"]);
  if (headName !== "HEAD") throw new FactoryError("failed", `the ${role}'s pi-slot ${folder} has branch ${headName} checked out; a role child runs at a detached checkout`);
  const systemPromptFile = join(input.dir, SYSTEM_PROMPT_FILE);
  const existingSession = await sessionFile({ dir: input.dir, id: input.sessionId });
  const isFileMissing = await access(systemPromptFile).then(() => false, () => true);
  const isFileDue = existingSession === null || isFileMissing;
  const context = await compose(role, { root: folder, rolePrompt: input.rolePrompt, ...(isFileDue ? input.systemMap : undefined) });
  if (isFileDue) await writeFile(systemPromptFile, context.system);
  const systemPrompt = await readFile(systemPromptFile, "utf8");
  const session = { dir: input.dir, id: input.sessionId };
  const at = new Date().toISOString();
  await recordContext(session, { type: "launch", at, role: input.agentRole, parts: launchParts(input, isFileDue, context.parts, systemPromptFile, systemPrompt) });
  await recordAgentLaunch({ handle: input.handle, role: input.agentRole, caller: input.caller, session, at });
  // The folder as it starts. `runCommand`: what a cancel does not stop, so a changed folder is always put back.
  const head = () => git(runCommand, folder, ["rev-parse", "HEAD"]);
  const start = { head: await head(), tree: await snapshotTree(runCommand, folder) };
  const assignment = { role: input.agentRole, agent: input.agent, systemPrompt, session: { dir: input.dir, id: input.sessionId }, values: input.values ?? {}, message: input.prompt };
  const startedAt = Date.now();
  const { events, end } = await runInHost(input, assignment, async (usage) => recordContext(session, { type: "first_answer", cacheShare: cacheHitRate(piUsage(usage)) }));
  const durationMs = Date.now() - startedAt;
  const finish = { head: await head(), tree: await snapshotTree(runCommand, folder) };
  const edited = nulList(await git(runCommand, folder, ["diff", "--name-only", "-z", start.tree, finish.tree]));
  if (finish.head !== start.head) edited.push(`HEAD moved to ${finish.head.slice(0, 12)}`);
  if (edited.length > 0) {
    // The folder is detached: none of these moves a branch.
    for (const args of [["checkout", "--quiet", "--force", "--detach", start.head], ["clean", "-fdq"], ["read-tree", "--reset", "-u", "HEAD", start.tree], ["reset", "--quiet"]]) await git(runCommand, folder, args);
    input.log(`the ${role} changed its worktree (${edited.join(", ")}): put back, its run is void`);
  }
  return { events, end, durationMs, edited, isSystemPromptWritten: isFileDue };
}

/** A run's recorded parts: the system prompt as sent (broken down when composed in this run), then its volatile parts. */
function launchParts(input: RoleLaunch, isFileDue: boolean, composed: readonly ContextPartRecord[], systemPromptFile: string, systemPrompt: string): ContextPartRecord[] {
  const stable = isFileDue ? composed.filter((part) => part.stable) : [contextPart(SYSTEM_PROMPT_FILE, systemPromptFile, true, systemPrompt)];
  const promptParts = input.promptParts ?? [];
  const isPromptComposed = input.prompt === promptParts.map((part) => part.text).join("\n\n");
  const message = isPromptComposed ? [] : [contextPart("message", "message", false, input.prompt)];
  return [...stable, ...promptParts, ...message];
}

const isAssistantEnd = (event: PiEvent): boolean => event.type === "message_end" && (event.message as { role?: string } | undefined)?.role === "assistant";

/**
 * One assignment in the slot's host: every event, and how it ended; a refused start ends `failed`.
 * `onFirstAnswer` gets the usage of the run's first assistant message.
 */
async function runInHost(input: RoleLaunch, assignment: Assignment, onFirstAnswer: (usage: unknown) => Promise<void>): Promise<{ events: PiEvent[]; end: RunEnd }> {
  const events: PiEvent[] = [];
  let run: AgentRun;
  try {
    run = await startAgent({ slot: input.slot, release: async () => {} }, assignment);
  } catch (error) {
    if (!(error instanceof FactoryError)) throw error;
    return { events, end: { kind: "failed", error: error.message } };
  }
  const collected = (async () => {
    let isAnswered = false;
    for await (const event of run.events()) {
      events.push(event);
      if (!isAnswered && isAssistantEnd(event)) {
        isAnswered = true;
        await onFirstAnswer((event.message as { usage?: unknown }).usage);
      }
      await input.onEvent?.(event);
    }
  })();
  let isIdle = false;
  const abortOnCancel = async (): Promise<RunEnd> => {
    while (!isIdle && !input.cancelled()) await Bun.sleep(CANCEL_POLL_MS);
    if (!isIdle) run.abort();
    return run.idle();
  };
  const end = await Promise.race([run.idle(), abortOnCancel()]).finally(() => (isIdle = true));
  await run.close();
  await collected;
  return { events, end };
}

/** One run of a reviewer child: the diff behind `read_diff`, the verdict read from its events. */
export async function runReviewer(input: ReviewerLaunch): Promise<ReviewerRun> {
  await mkdir(input.dir, { recursive: true });
  const diffFile = join(input.dir, `${input.diffName}.diff.json`);
  await writeFile(diffFile, JSON.stringify({ paths: input.diff.paths, patch: input.diff.patch }));
  const values = { ...input.values, [REVIEW_DIFF_ENV]: diffFile, FACTORY_BASE: input.base };
  const first = await runRoleChild("reviewer", { ...input, values });
  if (first === null) return abortedRun(input.agent);
  const firstOutput = readReviewerOutput(first.events);
  const isFollowUpDue = isVerdictMissing(first, firstOutput, input);
  const last = isFollowUpDue ? await runRoleChild("reviewer", { ...input, values, prompt: VERDICT_FOLLOW_UP, promptParts: undefined }) : first;
  if (last === null) return abortedRun(input.agent);
  const output = isFollowUpDue ? readReviewerOutput(last.events) : firstOutput;
  // A cancelled or failed run never yields a verdict, even when a verdict call is already in the stream.
  let status: ReviewStatus = "ok";
  if (last.end.kind === "cancelled" || input.cancelled()) status = "aborted";
  else if (last.end.kind !== "settled" || last.edited.length > 0 || rateLimitError(last.events) !== null) status = "failed";
  else if (output.findings === null) status = "malformed";
  return {
    status,
    findings: status === "ok" ? checkedClaims(output.findings ?? [], input.changed) : [],
    sessionId: input.sessionId,
    sessionFile: await sessionFile({ dir: input.dir, id: input.sessionId }),
    agent: input.agent,
    usage: isFollowUpDue ? addUsage(firstOutput.usage, output.usage) : output.usage,
    wallMs: isFollowUpDue ? first.durationMs + last.durationMs : last.durationMs,
    edited: last.edited,
  };
}

/** Downgrade to minor each claim that a file is missing or unchanged whose file is in fact in the change. */
function checkedClaims(findings: readonly Finding[], changed: readonly string[]): Finding[] {
  return findings.map((finding) => {
    const isFalseClaim = finding.unchanged === true && changed.includes(finding.file);
    if (!isFalseClaim) return finding;
    return { ...finding, severity: "minor", text: `${finding.text} (checked: ${finding.file} is in the change)` };
  });
}

const VERDICT_FOLLOW_UP = `You ended without calling \`${VERDICT_TOOL}\`. Call it now with your findings: a verdict written as text does not count, and an empty findings list approves.`;

/** A run that ended cleanly, edited nothing, did not end on a rate limit and gave no valid verdict call. */
function isVerdictMissing(run: RoleRun, output: ReviewerOutput, input: ReviewerLaunch): boolean {
  const isCleanEnd = run.end.kind === "settled" && !input.cancelled() && run.edited.length === 0 && rateLimitError(run.events) === null;
  return isCleanEnd && output.findings === null;
}

function abortedRun(agent: AgentLaunch): ReviewerRun {
  return { status: "aborted", findings: [], sessionId: null, sessionFile: null, agent, usage: NO_USAGE, wallMs: 0, edited: [] };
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
  const reviewed = await snapshotCommit(input.exec, input.root, "chore: the reviewed state");
  const map = await taskMap(input.root, input.diff.paths, reviewed);
  const { first: prompt, parts } = await compose("task-reviewer", {
    root: input.root,
    ...map.inputs,
    instruction:
      `Review the change of a task. The task is in ${requestFile}: read it with the read tool; read_diff shows its diff. Its worktree is the current directory. ` +
      `Look at the surrounding code where the diff alone is not enough, then finish with ${VERDICT_TOOL}. ` +
      `Follow-up messages from the user in the task file are part of the task: a change one of them asks for is on-request.`,
    gates: gatesSection(input.gates).join("\n").trim(),
  });
  const repo = (await primaryCheckout(input.exec, input.root)).primary;
  const owner = await taskOwner(input.root);
  const slotRequest = { repo, checkout: { commit: reviewed }, owner, child: true, cancelled: input.cancelled };
  const launch = { dir: reviewsDir, sessionId: randomUUID(), base: input.diff.base, agentRole: "task-reviewer" as const, handle: `reviewer:${owner.id}`, caller: { kind: "task" as const, id: owner.id }, agent, rolePrompt: input.rolePrompt, prompt, promptParts: parts.filter((part) => !part.stable), diff: input.diff, changed: input.diff.paths, diffName: `round-${round}` };
  // A task outside a wave: its Pi's stderr is the task's log.
  const log = (text: string) => console.error(`review: ${text}`);
  const run = (await withRoleSlot(slotRequest, (slot) => runReviewer({ ...launch, slot, cancelled: input.cancelled, log }))) ?? abortedRun(agent);
  const { status, findings, sessionFile, usage, wallMs } = run;
  return { round, status, approved: approvedFrom(status, findings), findings, model, sessionFile, usage, wallMs };
}

/** The task owner of the pi-slot `root` is or links to (a coder's session folder): the task whose run holds it. */
async function taskOwner(root: string): Promise<SlotOwner> {
  const slotDir = await realpath(root);
  const owner = (await lookPiSlots()).slots.find(({ slot }) => slot.dir === slotDir)?.owner;
  if (owner?.kind !== "task") throw new FactoryError("not_found", `no task works in ${root}`);
  return owner;
}
