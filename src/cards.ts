/**
 * Cards: the one view model of every factory event. A surface (Pi's TUI, gigachad-bot) renders a card as it is and
 * never computes one; the agent reads the same card as text (`cardText`). Pure: no I/O, no Pi import.
 * - `present`: a card that cannot be built is a quiet one titled `fallback`, never a failure: an action that happened
 *   must not be reported as failed
 * - Tone `attention` only for what needs a ruling; everything else is `quiet`
 * - `lineNotice`: a notice that only informs reaches the agent as one line; it reads details through actions
 * - `FactoryCard.cost` is in cents, every other cost in unrounded dollars. A card has no undefined field and no empty list: it survives a JSON round trip unchanged
 */
import { plural, scrub } from "./agent-view.ts";
import type { ContractChange } from "./contracts.ts";
import type { Notice } from "./notify.ts";
import type { TaskView } from "./core-tasks.ts";
import type { ProofView } from "./gates-prove.ts";
import { timeoutText, type Timeout } from "./run.ts";
import type { ScoutView } from "./scouts.ts";
import { isFinal, type Finding, type MinorFinding } from "./state.ts";
import type { SlotWait } from "./pi-slots.ts";
import { dollars, short } from "./util.ts";
import type { WaveUpdate, WaveView } from "./waves.ts";

export type CardKind = "wave" | "task" | "scout" | "proof" | "contract" | "decision" | "action" | "brainstorm" | "plan";
export type CardTone = "attention" | "quiet";
export type CardRow = { label: string; text: string };
export type CardFinding = { severity: "blocker" | "major" | "minor"; file?: string; line?: number; text: string };
/** A commit: `sha` short (8 characters), `subject` its subject line. */
export type CardCommit = { sha: string; subject: string };
/** A wave's task; `commit` the one it landed, absent when it landed none. */
export type CardTask = { key: string; title: string; state: string; commit?: CardCommit };
/** One specification of a landed plan; `cost` in DOLLARS, unlike `FactoryCard.cost`. */
export type CardSpecification = {
  id: string;
  title: string;
  /** Dollars, unrounded (unlike `FactoryCard.cost`); absent while unknown. */
  cost?: number;
  /** The directory name of the repository it was built in. */
  repo?: string;
  /** The tasks of the merged waves serving it, wave order then task order. */
  tasks?: CardTask[];
  /** The squash commit of each serving wave that landed squashed. */
  landed?: CardCommit[];
};
/** One section of a plan's summary; `items` is never empty. */
export type CardSection = { title: string; items: string[] };

/** Version 1 (contract `cards`). A renderer ignores fields it does not know. */
export interface FactoryCard {
  v: 1;
  kind: CardKind;
  tone: CardTone;
  /** One line, no `factory:` prefix. */
  title: string;
  /** The wave's tag, on every card of a wave or of its tasks. */
  tag?: string;
  /** The short id of the wave, task, scout or proof. */
  id?: string;
  state?: string;
  /** Cents (the v1 field readers depend on). */
  cost?: number;
  progress?: { done: number; total: number };
  rows?: CardRow[];
  findings?: CardFinding[];
  /** Markdown: the question, the message sent, a report, a brief. */
  text?: string;
  /** The notice key of the card this one answers (a decision). */
  answers?: string;
  /** A wave card: its own tasks only. */
  tasks?: CardTask[];
  /** Plan card: the landing commit on the target. */
  landing?: CardCommit & { target: string };
  /** Plan card: ms from the first wave's start to the last wave's end. */
  time?: number;
  /** Plan card: one per specification of the plan, in its order. */
  specifications?: CardSpecification[];
  /** Plan card: minor findings over all its waves. */
  minors?: { fixed: number; open: number };
  /** Plan card: the summary's non-empty sections, in order. */
  summary?: CardSection[];
}

type Draft = Omit<FactoryCard, "v" | "kind" | "tone" | "title"> & { kind?: CardKind; tone?: CardTone; title?: string };

/** `draft` without undefined, null or empty fields. */
function compact<T extends object>(draft: T): Partial<T> {
  return Object.fromEntries(Object.entries(draft).filter(([, value]) => value !== undefined && value !== null && value !== "" && !(Array.isArray(value) && value.length === 0))) as Partial<T>;
}

/** The card with no undefined field, no empty list and no empty text, inside its specifications too. */
export function card(kind: CardKind, tone: CardTone, title: string, draft: Draft = {}): FactoryCard {
  const { v: _v, kind: _kind, tone: _tone, title: _title, ...fields } = draft as Draft & { v?: 1 };
  const specifications = fields.specifications?.map((specification) => compact(specification) as CardSpecification);
  // SAFETY: compact keeps only Draft fields: with v, kind, tone and title a FactoryCard.
  return { v: 1, kind, tone, title, ...compact({ ...fields, specifications }) } as FactoryCard;
}

/** A cost in dollars as whole cents, the unit of `FactoryCard.cost`; undefined while unknown. */
export function cents(cost: number | null | undefined): number | undefined {
  return cost === null || cost === undefined ? undefined : Math.round(cost * 100);
}

/** `text` as a fenced block (output, logs): code, never markdown. */
export function fenced(text: string | null | undefined, lang = ""): string | undefined {
  if (text === null || text === undefined || text.trim() === "") return undefined;
  return `\`\`\`${lang}\n${text.trimEnd()}\n\`\`\``;
}

const row = (label: string, text: string | null | undefined | false): CardRow[] => (typeof text === "string" && text !== "" ? [{ label, text }] : []);
/** What a runner waits for (`waitingForSlot`), empty when nothing. */
export const slotWait = (kind: SlotWait | undefined): string => (kind === undefined ? "" : kind === "pi-slot" ? "waits for a pi-slot" : `waits for a ${kind} slot`);

/** A landing whose fast-forward left the target's checkout with its uncommitted changes conflicting (`MergeData.stashConflicts`). */
const stashRow = (files: string[] | undefined): CardRow[] =>
  row("checkout", files && `the uncommitted changes in the target's checkout conflict with the merge in ${files.join(", ")}: resolve them there (git stash list holds them)`);

/** Milliseconds as whole minutes: `41m`, `1h06m`. */
export function duration(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  return minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, "0")}m`;
}

/** The actions valid now, the last row of a card an agent acts on. */
const next = (actions: readonly string[]): CardRow => ({ label: "next", text: actions.length === 0 ? "none, it runs" : actions.join(", ") });

/** Lines of a failure or a gate's output shown: its first line (what failed), then the last ones of the rest. */
const TAIL_LINES = 20;
function tail(text: string): string {
  const [first, ...rest] = text.trimEnd().split("\n");
  return [first, ...rest.slice(-TAIL_LINES)].join("\n");
}

/** The blocker and major `findings`, then every minor one stored with the review (and the wave's task) that found it. */
function findingsOf(findings: readonly Finding[], minors: readonly MinorFinding[] = []): CardFinding[] {
  const minor = minors.map((found) => ({ ...found, severity: "minor" as const, text: `${found.text} (${found.task === undefined ? "" : `task ${found.task}, `}review ${found.round})` }));
  return [...findings.filter((finding) => finding.severity !== "minor"), ...minor].map(({ severity, file, line, text }) => ({
    severity: severity as CardFinding["severity"],
    text,
    ...(file === "" ? {} : { file }),
    ...(line === null ? {} : { line }),
  }));
}

export function taskState(task: TaskView): string {
  return task.interrupted ? "interrupted" : (task.state ?? "starting");
}

/** A task: its id, tag, state, cost and every fact of its state; the question, the failure or the coder's last message as text. */
/** The limits a task's or wave's steps ran into, for the retrospective. */
function timeoutsRow(timeouts: Timeout[] = []): CardRow[] {
  return row("timeouts", timeouts.map(timeoutText).join(" · "));
}

export function taskCard(task: TaskView, title: string, tone: CardTone = "quiet", kind: CardKind = "task"): FactoryCard {
  const asked = task.state === "waiting_answer" && !task.interrupted;
  const review = task.review !== null && !task.review.approved ? task.review : null;
  return card(kind, tone, title, {
    tag: task.tag,
    id: short(task.id),
    state: taskState(task),
    cost: cents(task.usage?.cost),
    rows: [
      ...row("task", task.title),
      ...row("wave", task.wave !== null && short(task.wave)),
      ...row("round", task.round === null ? null : String(task.round)),
      ...row("interrupted", task.interrupted && `${task.state ?? "no state yet"}, no runner lives`),
      ...row("why", task.state === "blocked" || (task.state !== null && isFinal(task.state)) ? task.reason : null),
      ...row("review", review !== null && `${review.round}: ${review.status === "ok" ? "rejected" : `failed (${review.status})`}`),
      ...row("merged", task.merged !== null && short(task.merged)),
      ...stashRow(task.stashConflicts),
      ...row("slot", slotWait(task.waitingForSlot)),
      ...row("flaky", task.flaky.join(", ")),
      ...timeoutsRow(task.timeouts),
      next(task.actions.map((action) => (action === "tasks.message" && asked ? "tasks.message (answers it)" : action))),
    ],
    findings: findingsOf(review?.findings ?? [], task.minors),
    text: asked ? (task.question ?? "(the question is not recorded)") : task.state === "blocked" && task.failure !== null ? fenced(tail(task.failure)) : (task.lastMessage ?? undefined),
  });
}

/** The pending tasks that never can start: a task they wait for, directly or through others, is cancelled. */
export function unreachableTasks(tasks: WaveView["tasks"]): string[] {
  const byKey = new Map(tasks.map((task) => [task.key, task]));
  const memo = new Map<string, boolean>();
  const dead = (key: string): boolean => {
    const known = memo.get(key);
    if (known !== undefined) return known;
    memo.set(key, false); // a cycle proves nothing
    const task = byKey.get(key);
    const result = task === undefined || task.state === "cancelled" || (task.state === "pending" && task.after.some(dead));
    memo.set(key, result);
    return result;
  };
  return tasks.filter((task) => task.state === "pending" && task.after.some(dead)).map((task) => task.key);
}

export function waveState(view: WaveView): string {
  if (view.interrupted) return "interrupted";
  if (view.stage === "queued" && view.stuck) return "queued: can never start";
  return view.stage;
}

/** `docs (request), wave (title)`: what `tasks.update` and `waves.update` changed, each once, last change last. */
function updated(updates: readonly WaveUpdate[]): string {
  const changed = new Map<string, Set<string>>();
  for (const update of updates) {
    const name = update.key ?? "wave";
    const fields = changed.get(name) ?? new Set<string>();
    changed.delete(name);
    for (const field of update.fields) fields.add(field);
    changed.set(name, fields);
  }
  return [...changed].map(([name, fields]) => `${name} (${[...fields].join(", ")})`).join(", ");
}

/** A task: its title, state (`interrupted` over its own) and, once merged, its commit (a wave task's title is its commit's subject). */
export function cardTask({ key, title, state, interrupted, merged }: { key: string; title: string; state: string; interrupted: boolean; merged: string | null }): CardTask {
  const task = { key, title, state: interrupted ? "interrupted" : state };
  return merged === null ? task : { ...task, commit: { sha: short(merged), subject: title } };
}

/** A wave: tag, id, stage, cost, progress, its tasks, every fact of its stage; the open findings. */
export function waveCard(view: WaveView, title: string, tone: CardTone = "quiet", kind: CardKind = "wave"): FactoryCard {
  const last = view.reviews.at(-1);
  const multiline = view.detail !== null && view.detail.includes("\n");
  const failedGate = view.stage === "blocked" && (view.reason === "gates" || view.reason === "base_red") ? view.gates.findLast((gate) => !gate.passed) : undefined;
  return card(kind, tone, title, {
    tag: view.tag,
    id: short(view.id),
    state: waveState(view),
    cost: cents(view.usage?.cost),
    progress: { done: view.counts.done, total: view.counts.total },
    tasks: view.tasks.map(cardTask),
    rows: [
      ...row("wave", view.title),
      ...row("specifications", (view.specifications ?? []).join(", ")),
      ...row("origin", view.origin === null && "none: this wave reports to nobody"),
      ...row("active", view.stages.join(", ")),
      ...row("interrupted", view.interrupted && `${view.stage}, no runner lives`),
      ...row("why", [view.reason, multiline ? null : view.detail].filter((part) => part !== null).join(": ")),
      ...row("waits for", view.stage === "queued" && view.after.map(short).join(", ")),
      ...row("stacked on", view.stackedOn.map(short).join(", ")),
      ...row("can never start", view.stage === "building" && unreachableTasks(view.tasks).join(", ")),
      ...row("scouts", view.scouts.map((scout) => `${scout.concern} ${scout.state}${scout.usage === null ? "" : ` ${dollars(scout.usage.cost)}`}`).join(", ")),
      // Parts under half a minute left out; no row before the wave built for one.
      ...row("time", view.time.total >= 30_000 && Object.entries(view.time).filter(([key, ms]) => key === "total" || ms >= 30_000).map(([key, ms]) => `${key} ${duration(ms)}`).join(" · ")),
      ...timeoutsRow(view.timeouts),
      ...row("review", view.stage === "reviewing" ? `${view.reviews.length + 1} runs` : last && `${last.round}: ${last.verdict}${last.verdict === "failed" ? ` (${last.status})` : ""}`),
      ...row("gates failed", failedGate?.phase),
      ...row("red on base", failedGate?.baseRed?.join(", ")),
      ...row("merged", view.merge !== null && `${short(view.merge.from)}..${short(view.merge.to)} into ${view.target}`),
      ...stashRow(view.merge?.stashConflicts),
      ...row("history", view.merge?.ref !== undefined && `${view.merge.ref} (${plural(view.merge.commits ?? 0, "commit")})`),
      ...row("slot", slotWait(view.waitingForSlot)),
      ...row("flaky", [...new Set(view.gates.flatMap((gate) => gate.flaky ?? []))].join(", ")),
      ...row("updated", updated(view.updates)),
      ...(view.feedback ?? []).map((entry) => ({
        label: `feedback ${entry.kind}`,
        text: [`${entry.role}, ${entry.task === null ? "the wave" : `task ${short(entry.task)}`}: ${entry.what}`, entry.cost && `cost: ${entry.cost}`, entry.suggestion && `suggestion: ${entry.suggestion}`].filter(Boolean).join(" · "),
      })),
      ...row("minors", view.points !== null && view.points.fixed + view.points.left > 0 && `fixed ${view.points.fixed}, left ${view.points.left}`),
      ...row("open points", view.points !== null && `${view.points.open} of this wave, ${view.points.planOpen} in the plan: plans.report lists them`),
      next(view.actions),
    ],
    findings: view.points !== null ? [] : [...findingsOf(last?.findings ?? [], view.minors), ...view.notes.map((note) => ({ severity: "minor" as const, text: `${note.kind}: ${note.text} (task ${note.task})` }))],
    text: [multiline ? fenced(view.detail) : undefined, failedGate && (fenced(tail(failedGate.log ?? "")) ?? "no output")].filter(Boolean).join("\n\n"),
  });
}

/** A scout: id, state, cost, concern; the report as text, else what it wrote so far. */
export function scoutCard(scout: ScoutView, title: string, tone: CardTone = "quiet"): FactoryCard {
  return card("scout", tone, title, {
    id: short(scout.id),
    state: scout.interrupted ? "interrupted" : scout.state,
    cost: cents(scout.usage?.cost),
    rows: [
      ...row("concern", scout.concern),
      ...(scout.questions ?? []).flatMap((question) => row("question", question)),
      ...row("error", scout.error),
      ...row("report", scout.reportPath),
      ...row("written", scout.report === null && (scout.written.join(", ") || "nothing yet")),
    ],
    text: scout.report?.trimEnd(),
  });
}

/** A gate proof: id, state, branch and commit, each step; the failing step's tail as text. */
export function proofCard(proof: ProofView, title: string, tone: CardTone = "quiet"): FactoryCard {
  const runs = proof.state === "running" && !proof.interrupted;
  return card("proof", tone, title, {
    id: short(proof.id),
    state: proof.interrupted ? "interrupted" : proof.state,
    rows: [
      ...row("branch", `${proof.branch} at ${short(proof.commit)}`),
      ...proof.steps.map((step) => ({ label: step.passed ? "passed" : "failed", text: step.command })),
      ...row("flaky", proof.flaky.join(", ")),
      ...row("failing", proof.failing?.step),
      ...row("log", proof.failing?.log),
      { label: "next", text: runs ? "none, it runs (tasks.wait {ids})" : proof.state === "failing" || proof.interrupted ? "fix the branch, then gates.prove again" : "waves.start on it" },
    ],
    text: proof.failing === null ? undefined : (fenced(tail(proof.failing.tail)) ?? "no output"),
  });
}

/** The row naming a changed part: added, removed or changed, by path and section. */
export function changeRow(change: ContractChange): CardRow {
  const label = change.old === null ? "added" : change.new === null ? "removed" : "changed";
  return { label, text: change.section === undefined ? change.path : `${change.path} · ${change.section}` };
}

const UNKNOWN_OLD_TEXT = "not known: the store was edited directly";

/** `contracts.apply` changed a contract the wave's done tasks worked by. */
export function contractCard(view: WaveView, name: string, changes: readonly ContractChange[], done: readonly string[]): FactoryCard {
  const changeRows = changes.flatMap((change) => [changeRow(change), ...row("old", change.old === undefined ? UNKNOWN_OLD_TEXT : change.old ?? undefined), ...row("new", change.new ?? undefined)]);
  return card("contract", "quiet", `contract ${name} changed`, {
    tag: view.tag,
    id: short(view.id),
    rows: [...changeRows, ...row("done tasks", done.join(", ")), { label: "next", text: "the done tasks may need a follow-up task" }],
  });
}

/** A supervisor's action on a card's subject as a decision: no findings, `text` what was sent or changed, `rows` (given) instead of the subject's. */
export function decision(subject: FactoryCard, title: string, text?: string, rows?: CardRow[]): FactoryCard {
  const { findings: _findings, text: _text, ...rest } = subject;
  return card("decision", "quiet", title, { ...rest, text, ...(rows === undefined ? {} : { rows }) });
}

/** `text` under `label`, every continuation line indented as deep as the first. */
function labelled(label: string, text: string): string[] {
  const [first, ...rest] = text.trimEnd().split("\n");
  return [`  ${label}: ${first}`, ...rest.map((line) => `    ${line}`)];
}

/**
 * A card as the agent reads it: one header line (title, the id when the title lacks it, state, progress, tag, cost),
 * `label: text` per row, one line per finding, the text as it is (a report is read whole), then `next:`.
 */
function cardHead({ title, id, state, progress, tag, cost }: FactoryCard): string {
  const head = [title, id !== undefined && !title.includes(id) && `id ${id}`, state, progress && `${progress.done}/${progress.total} done`, tag !== undefined && !title.includes(tag) && tag, cost !== undefined && dollars(cost / 100)];
  return head.filter((part) => typeof part === "string" && part !== "").join("  ");
}

/** A task as the agent reads it: its title, its state unless done. */
const taskLine = ({ title, state }: CardTask): string => (state === "done" ? title : `${title}  ${state}`);

/** A specification as the agent reads it: `<id>: <title>  $<cost>`, then its repository, landed subjects and task commits one level deeper. */
function specificationLines({ id, title, cost, repo, landed = [], tasks = [] }: CardSpecification): string[] {
  const head = cost === undefined ? `${id}: ${title}` : `${id}: ${title}  ${dollars(cost)}`;
  const details = [
    ...(repo === undefined ? [] : labelled("repo", repo)),
    ...landed.flatMap((commit) => labelled("landed", commit.subject)),
    ...tasks.flatMap((task) => labelled("commit", taskLine(task))),
  ];
  return [`  ${head}`, ...details.map((line) => `  ${line}`)];
}

/** The plan card's parts besides its rows: specifications, minors and summary sections. */
function planLines({ specifications = [], minors, summary = [] }: FactoryCard): string[] {
  return [
    ...specifications.flatMap(specificationLines),
    ...(minors === undefined ? [] : [`  minors: fixed ${minors.fixed}, open ${minors.open}`]),
    ...summary.flatMap((section) => [`  ${section.title}:`, ...section.items.map((item) => `    - ${item}`)]),
  ];
}

export function cardText(built: FactoryCard): string {
  const { rows = [], findings = [], tasks = [], landing, time, text } = built;
  const lines = [cardHead(built)];
  if (landing !== undefined) lines.push(`  landing: ${landing.target} at ${landing.sha} ${landing.subject}`);
  if (time !== undefined) lines.push(`  time: ${duration(time)}`);
  for (const { label, text: value } of rows) if (label !== "next") lines.push(...labelled(label, value));
  for (const finding of findings) {
    const where = finding.file === undefined ? "" : finding.line === undefined ? `${finding.file}  ` : `${finding.file}:${finding.line}  `;
    lines.push(`  ${finding.severity}  ${where}${finding.text.replace(/\s*\n\s*/g, " ")}`);
  }
  for (const task of tasks) lines.push(`  ${taskLine(task)}`);
  lines.push(...planLines(built));
  if (text !== undefined) lines.push(text.trimEnd());
  for (const { label, text: value } of rows) if (label === "next") lines.push(`  next: ${value}`);
  return lines.join("\n");
}

/** The row labels a line notice keeps beside its head. */
const LINE_ROW_LABELS = ["open points", "plan"];

/** A card as one line: its head, the rows labelled `LINE_ROW_LABELS`, then `next:`. */
export function cardLine(built: FactoryCard): string {
  const rows = built.rows ?? [];
  const oneLine = (value: string) => value.replace(/\s*\n\s*/g, " ");
  const kept = rows.filter((row) => LINE_ROW_LABELS.includes(row.label)).map((row) => ` · ${row.label}: ${oneLine(row.text)}`);
  const next = rows.filter((row) => row.label === "next").map((row) => `  next: ${oneLine(row.text)}`);
  return oneLine([cardHead(built), ...kept, ...next].join(""));
}

/**
 * The card `build` makes (the first of several: the others are its subjects, `tasks.wait`'s) and the agent's text of
 * them, scrubbed (`keepPaths`: see `scrub`). A build that throws is a quiet card titled `fallback`, and that its text.
 * The text leaves out the card's text and rows that are one of `sent` (the request or message the agent sent): the card
 * shows it to people, the agent holds it already.
 */
export function present(build: () => FactoryCard | FactoryCard[], fallback: string, keepPaths = false, sent: unknown[] = []): { card: FactoryCard; text: string } {
  try {
    const [first, ...more] = [build()].flat();
    const receipt = { ...first, text: sent.includes(first.text) ? undefined : first.text, rows: first.rows?.filter((row) => !sent.includes(row.text)) };
    const nested = more.map((subject) => cardText(subject).replace(/^/gm, "  "));
    return { card: first, text: scrub([cardText(receipt), ...nested].join("\n"), keepPaths) };
  } catch {
    return { card: card("action", "quiet", fallback), text: fallback };
  }
}

/** The notice `key` to `origin` of the card `build` makes; a card that cannot be built is a quiet one titled `title`. */
export function notice(key: string, origin: string, title: string, build: () => FactoryCard): Notice {
  const { card, text } = present(build, title);
  return { key, origin, text: `factory: ${text}`, card, needsAnswer: false };
}

/** `notice`, its text one line (`cardLine`): for a notice that only informs, details stay with `waves.get`. */
export function lineNotice(key: string, origin: string, title: string, build: () => FactoryCard): Notice {
  const { card } = present(build, title);
  return { key, origin, text: `factory: ${scrub(cardLine(card))}`, card, needsAnswer: false };
}
