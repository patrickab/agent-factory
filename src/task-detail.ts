/**
 * A task for its reader, as markdown: its brief, its final message once it is finished, then what was said to and by
 * its coder in order. Consumes a `TaskView` and its timeline (`tasks.timeline`), provides `taskDetail`. Pure: no I/O.
 *
 * - Brief: the request of the `factory-task` entry
 * - Messages, oldest first: every message sent to the coder but the request (`→`), its questions to the supervisor and
 *   the message that ended each of its turns (`←`), each failed gate and each rejecting review (`→`)
 * - `name`: the name of the row that opened it, in full, first on the facts line (a grid cuts long names)
 * - A wave's orchestrator (`orchestratorDetail`, an `OrchestratorView`): the contracts it wrote, the tasks it wrote,
 *   its questions with their answers, each in order of writing
 * - A wave's reviewer (`reviewerDetail`): its task reviews and the wave's own passes, oldest first, with their findings
 * - A plan's planner (`plannerDetail`): its execution plan, each entry as `plans.get` writes it
 * - A plan's architect (`architectDetail`, its log): its turns, the last done turn's decisions and per wave its contracts
 * - A plan's pending changes (`pendingDetail`): old and new text per goal, as `plans.pending` writes it
 */
import type { TaskView, TimelineEntry } from "./core-tasks.ts";
import type { TaskRole } from "./task-shape.ts";
import type { OrchestratorView } from "./wave-views.ts";
import type { ArchitectEvent } from "./architect.ts";
import type { ExecutionPlan, PlannedState } from "./execution-plan.ts";
import { plannedMarkdown } from "./feature-plans.ts";
import { changesMarkdown, type PlanChange } from "./plan-file.ts";
import type { WaveReview, WaveTaskReview, WaveView } from "./waves.ts";
import { type AgentLaunch, isFinal, type Finding } from "./state.ts";
import { dollars, kiloTokens } from "./util.ts";

/** Lines of a failed gate's output shown. */
const GATE_TAIL_LINES = 15;

function clock(at: string): string {
  const time = new Date(at);
  return Number.isNaN(time.getTime()) ? "" : ` · ${String(time.getHours()).padStart(2, "0")}:${String(time.getMinutes()).padStart(2, "0")}`;
}

function field<T>(data: object, key: string): T | undefined {
  return (data as Record<string, T | undefined>)[key];
}

function findingLine(finding: Finding): string {
  return `- ${finding.severity} \`${finding.file}${finding.line === null ? "" : `:${finding.line}`}\` ${finding.text}`;
}

function section(title: string, items: string[]): string[] {
  return [`## ${title}`, items.length > 0 ? items.join("\n\n") : "_none_"];
}

/** The messages section's blocks: heading line, then text. */
function messages(entries: readonly TimelineEntry[], role: TaskRole): string[] {
  const blocks: string[] = [];
  const block = (entry: TimelineEntry, who: string, text: string) => blocks.push(`**${who}**${clock(entry.at)}\n\n${text.trim()}`);
  let users = 0;
  entries.forEach((entry, index) => {
    const text = field<string>(entry.data, "text") ?? "";
    if (entry.kind === "user") {
      // the first one is the request: the brief
      if (users++ > 0) block(entry, `→ to the ${role}`, text);
    } else if (entry.kind === "question") {
      block(entry, `← the ${role} asks`, text);
    } else if (entry.kind === "coder") {
      // what ended a turn: the last of the coder's messages in a row
      if (entries[index + 1]?.kind !== "coder") block(entry, `← from the ${role}`, text);
    } else if (entry.kind === "gate" && field<number | null>(entry.data, "exitCode") !== 0) {
      const tail = (field<string>(entry.data, "outputTail") ?? "").trimEnd().split("\n").slice(-GATE_TAIL_LINES).join("\n");
      block(entry, `→ gate failed: \`${(field<string[]>(entry.data, "argv") ?? []).join(" ")}\``, `\`\`\`\n${tail}\n\`\`\``);
    } else if (entry.kind === "review" && field<boolean>(entry.data, "approved") === false) {
      const findings = field<Finding[]>(entry.data, "findings") ?? [];
      block(entry, "→ review rejected", findings.map(findingLine).join("\n"));
    }
  });
  return blocks;
}

export function taskDetail(view: TaskView, entries: readonly TimelineEntry[], name?: string): string {
  const task = entries.find((entry) => entry.kind === "task");
  const state = view.interrupted ? "interrupted" : (view.state ?? "starting").replace(/_/g, " ");
  const facts = [...(name === undefined ? [] : [name]), state, ...(view.round ? [`round ${view.round}`] : []), ...(view.usage ? [dollars(view.usage.cost)] : []), view.tag];
  const said = messages(entries, view.role);
  return [
    `# ${view.title}`,
    facts.join(" · "),
    "## Brief",
    (task && field<string>(task.data, "request")) || "_not recorded yet_",
    ...(view.state !== null && isFinal(view.state) && view.lastMessage ? ["## Final message", view.lastMessage] : []),
    ...(view.question ? ["## Open question", view.question] : []),
    "## Messages",
    said.length > 0 ? said.join("\n\n---\n\n") : "_none_",
  ].join("\n\n");
}

/** A recorded launch as facts: tier, model, thinking when passed. */
function launchFacts(agent: AgentLaunch | null): string[] {
  if (agent === null) return [];
  return [agent.tier, agent.model, ...(agent.thinking === null ? [] : [`thinking ${agent.thinking}`])];
}

export function orchestratorDetail(view: OrchestratorView): string {
  return [
    `# Orchestrator of wave ${view.tag}`,
    [...launchFacts(view.agent), ...(view.usage ? [dollars(view.usage.cost), `${kiloTokens(view.usage.output)} out`] : [])].join(" · "),
    ...section("Contracts", view.contracts.map((contract) => `**${contract.name}**\n\n\`\`\`\n${JSON.stringify(contract.op, null, 2)}\n\`\`\``)),
    ...section("Tasks", view.tasks.map((task) => `- **${task.key}** ${task.title}`)),
    ...section("Questions", view.questions.map((asked) => `**← task ${asked.task} asks**\n\n${asked.question.trim()}\n\n**→ answer**\n\n${asked.answer.trim() || "_none yet_"}`)),
  ].join("\n\n");
}

function reviewBlock(review: WaveReview, who: string): string {
  const findings = review.findings.map(findingLine);
  return [`**${who}round ${review.round} · ${review.verdict}**${clock(review.at)}`, ...(findings.length > 0 ? [findings.join("\n")] : [])].join("\n\n");
}

export function reviewerDetail(wave: Pick<WaveView, "tag" | "reviews"> & { taskReviews: readonly WaveTaskReview[] }): string {
  const all = [...wave.taskReviews, ...wave.reviews];
  const cost = all.reduce((total, review) => total + review.usage.cost, 0);
  return [
    `# Reviewer of wave ${wave.tag}`,
    `${all.length} reviews · ${dollars(cost)}`,
    ...section("Task reviews", wave.taskReviews.map((review) => reviewBlock(review, `${review.key} · `))),
    ...section("Wave reviews", wave.reviews.map((review) => reviewBlock(review, ""))),
  ].join("\n\n");
}

export function plannerDetail(store: string, execution: { at: string; by: ExecutionPlan["by"]; waves: PlannedState[] } | null): string {
  const heading = `# Planner of ${store}`;
  if (execution === null) return [heading, "_no execution plan yet_"].join("\n\n");
  return [heading, `execution plan written by the ${execution.by}${clock(execution.at)}`, execution.waves.flatMap(plannedMarkdown).join("\n")].join("\n\n");
}

export function architectDetail(store: string, events: readonly ArchitectEvent[]): string {
  const heading = `# Architect of ${store}`;
  const starts = events.flatMap((event) => (event.kind === "turn" ? [event] : []));
  if (starts.length === 0) return [heading, "_no turn yet_"].join("\n\n");
  const ends = events.flatMap((event) => (event.kind === "end" ? [event] : []));
  const turnLines = starts.map((start) => {
    const end = ends.find((event) => event.id === start.id);
    const outcome = end === undefined ? "not ended" : end.state === "failed" ? `failed: ${end.error}` : "done";
    return `- ${clock(start.at)} ${outcome}`;
  });
  const lastDone = ends.findLast((event) => event.state === "done");
  if (lastDone === undefined || lastDone.state !== "done") return [heading, ...section("Turns", turnLines)].join("\n\n");
  const decisions = lastDone.decisions.map(({ decision, reason }) => `- ${decision}: ${reason}`);
  const waves = lastDone.waves.map(({ tag, provides, consumes }) => `- ${tag}: provides ${provides.join(", ") || "none"} · consumes ${consumes.join(", ") || "none"}`);
  return [heading, ...section("Turns", turnLines), ...section("Decisions", decisions), ...section("Contracts per wave", waves)].join("\n\n");
}

export function pendingDetail(store: string, changes: readonly PlanChange[]): string {
  const heading = `# Pending changes of ${store}`;
  // empty when the buffer was flushed between the look and the click
  if (changes.length === 0) return [heading, "_nothing pending_"].join("\n\n");
  return [heading, changesMarkdown([...changes])].join("\n\n");
}
