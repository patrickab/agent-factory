/**
 * The reviewer child: a Pi that sees the diff through `read_diff` and answers only through `submit_verdict`. One
 * launch per review (`runReviewer`), for a task's own review and a wave's reviewer session; a reviewer that ends
 * without a verdict call gets one follow-up message in the same session.
 * - The reviewer has no time limit: it runs until it answers or is cancelled
 * - It has a shell but never edits: a worktree it changed is put back and its verdict is void (`failed`)
 * - It runs as a read-only role child (`agents/role-child.ts`): slot, rate-limit rerun and agent record are there
 */
import { randomUUID } from "node:crypto";
import { mkdir, readdir, realpath, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { primaryCheckout, snapshotCommit, type TaskDiff } from "../base/git.ts";
import { compose } from "../agents/context-launcher.ts";
import { taskMap } from "../agents/context-map.ts";
import type { PiEvent } from "../pool/pi-slot-host.ts";
import { lookPiSlots, type SlotOwner } from "../pool/pi-slots.ts";
import { sessionFile } from "../agents/agent-runs.ts";
import { rateLimitError, runRoleChild, withRoleSlot, type RoleLaunch, type RoleRun } from "../agents/role-child.ts";
import type { Exec } from "../base/run.ts";
import { agentDir } from "../base/settings.ts";
import type { AgentLaunch, Finding, Severity, Usage } from "../answers.ts";
import { approvedFrom, type GateData, type ReviewData, type ReviewStatus, type Task } from "./state.ts";
import { saveDeadTaskWork } from "./merge.ts";
import { addUsage, FactoryError, NO_USAGE, piUsage } from "../base/util.ts";

export const VERDICT_TOOL = "submit_verdict";
export const REVIEW_DIFF_ENV = "FACTORY_REVIEW_DIFF";
/** How an earlier review's tool result reaches the reviewer's model (`pi/reviewer-tool.ts`). */
export const STUB_PREFIX = "[reviewed]";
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


export interface ReviewerLaunch extends RoleLaunch {
  /** The commit the reviewed change starts at: the reviewer's `FACTORY_BASE`. */
  base: string;
  diff: Pick<TaskDiff, "paths" | "patch">;
  /** The paths of the whole change under review against its base: checks a finding's `unchanged` claim. */
  changed: readonly string[];
  /** The diff file's name in `dir`, without `.diff.json`. */
  diffName: string;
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
  const slotRequest = { repo, checkout: { commit: reviewed }, owner, child: true, cancelled: input.cancelled, saveDeadHolderWork: saveDeadTaskWork };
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
