/**
 * Notifications: what the factory tells the Pi session that started a task or declared a wave, without being asked.
 * Pure: no I/O. Claimed in `actions-notices.ts` (`notified.ts`), delivered by `pi/notifier.ts`.
 * - A key names one event: the same event never gets a second key, a new one always does (a coder may ask twice)
 * - A wave's task notifies only while its wave builds; past `building`, and while the wave is interrupted, the wave's
 *   notice covers it
 * - A wave's or task's notice carries its plan and the `at` of the state its key names: the notifier folds an
 *   informing one older than the session's last turn into one line per plan (`isFoldable`, `foldedNotices`)
 * - An origin-less wave and task notify the `receiver` of `pendingNotices`, who names it as the notice's origin
 * - A wave's notice shows its status and only the tasks changed since the wave's last notice (`noticedAt`), never its
 *   scouts' concerns; `waves.get` shows the whole wave
 * - Blocks of one cause within `BLOCK_GROUP_WINDOW_MS` are one notice (`groupBlockedTasks`): it `covers` the other
 *   members' keys, which `notified.ts` claims with its own, so each block is delivered once
 */
import { onlyAdds, type ContractChange } from "../wave/contracts.ts";
import { blockedTasksCard, contractCard, failureExcerpt, lineNotice, notice, taskCard, taskNoticeCard, unreachableTasks, waveNoticeCard } from "../views/cards.ts";
import { card, type FactoryCard } from "../base/card.ts";
import { needsAttention, type TaskView } from "../task/task-views.ts";
import { waveNeedsAttention } from "../wave/wave-views.ts";
import { planNameOf } from "../wave/wave-store.ts";
import { isFinal } from "../task/state.ts";
import { short } from "../base/util.ts";
import type { WaveView } from "../answers.ts";
import { awaitsRuling, awaitsWaveRuling, isAnsweredAt, isRoundsBlock, milestoneEnded, openOrchestratorQuestionIndex, tagPrefix, untoldContractChanges, untoldMessages, waveFinal, waveTasksMerged, type WaveEvent, type WaveFile } from "../wave/wave-record.ts";

/**
 * `brief` is what the agent reads (the message's `content`): at most three lines, a question whole. `text` the whole
 * report as the agent's text and `card` the readable form (`cards.ts`): both for the transcript only, never the model's
 * context. `needsAnswer`: its task or wave needs attention as `tasks.wait` judges it.
 * `at` and `plan` (null: no plan): set by the wave and task notices only, a feature's notice is never folded.
 */
export type Notice = { key: string; origin: string; text: string; brief: string; card: FactoryCard; needsAnswer: boolean; startsTurn?: true; at?: string; plan?: string | null; covers?: string[] };

/**
 * A wave as notifications judge it: its view and the kinds and times of its log's events. `noticedAt`: when a notice of
 * it was last sent (epoch ms), absent before the first.
 */
export type NoticeWave = { view: WaveView; events: readonly { kind: string; at?: string }[]; noticedAt?: number };

/** Items a look read, by the name of the namespace (or other reader) they are for. */
export type LookedItems = Readonly<Record<string, readonly unknown[]>>;

/** The notices of the namespaces' items, in the namespaces' order: handed in by the actions tier, which owns the namespaces. */
export type NamespaceNotices = (looked: LookedItems) => Notice[];

/** `notice` with the plan and the time of the state it reports. */
function stamped<T extends Notice>(notice: T, plan: string | null, at: string | undefined): T {
  return { ...notice, plan, at };
}

const TASK_EVENTS: Record<string, string> = {
  waiting_answer: "a coder asks",
  blocked: "is blocked",
};

function taskEvent(task: TaskView): string | null {
  if (task.running) return null;
  if (task.interrupted) return "interrupted";
  if (task.state === null) return null;
  return Object.hasOwn(TASK_EVENTS, task.state) ? task.state : null;
}

export function taskNotice(task: TaskView, origin: string): Notice | null {
  const event = taskEvent(task);
  if (event === null) return null;
  const what = event === "waiting_answer" ? TASK_EVENTS[event] : event === "interrupted" ? `task ${short(task.id)} was interrupted` : `task ${short(task.id)} ${TASK_EVENTS[event]}`;
  const key = `task:${task.id}:${event}:${task.round ?? 0}@${task.at ?? ""}`;
  const asks = event === "waiting_answer" ? { withText: true } : {};
  return stamped(notice(key, origin, what, () => taskNoticeCard(task, what), asks), task.plan, task.at ?? undefined);
}

/** Time in which blocks of one cause reach the supervisor as one notice; the first block's notice waits for it. */
export const BLOCK_GROUP_WINDOW_MS = 3 * 60_000;

/** What blocked a task: its failed step and first error line (`failureExcerpt`); null when no failure says. */
function blockCause(task: TaskView): string | null {
  if (task.state !== "blocked" || task.failure === null) return null;
  return `${task.repo}\n${failureExcerpt(task.failure).slice(0, 2).join("\n")}`;
}

const isAtWork = (task: TaskView): boolean => task.running && (task.state === "running" || task.state === "merging");

/**
 * `pending` (notices not delivered yet) with the blocks of one cause grouped: the blocks within `BLOCK_GROUP_WINDOW_MS`
 * of the earliest are one notice naming each task, keyed by the earliest's and covering the others'. A group is held
 * (left out, the next look judges it again) while its window is open and another task of its repository is at work.
 */
export function groupBlockedTasks(pending: readonly Notice[], tasks: readonly TaskView[], now: number): Notice[] {
  const blockKeys = new Map<string, TaskView>();
  for (const task of tasks) {
    const key = taskNotice(task, "")?.key;
    if (key !== undefined && blockCause(task) !== null) blockKeys.set(key, task);
  }
  const blocks = pending.filter((each) => blockKeys.has(each.key)).sort((a, b) => Date.parse(a.at ?? "") - Date.parse(b.at ?? ""));
  const replaced = new Map<Notice, Notice | null>();
  for (const sameCause of Map.groupBy(blocks, (each) => blockCause(blockKeys.get(each.key)!)).values()) {
    let rest = sameCause;
    while (rest.length > 0) {
      const windowEnd = Date.parse(rest[0].at ?? "") + BLOCK_GROUP_WINDOW_MS;
      // The first always belongs: an unparsable `at` would otherwise make an empty group and loop forever.
      const group = [rest[0], ...rest.slice(1).filter((each) => Date.parse(each.at ?? "") < windowEnd)];
      rest = rest.slice(group.length);
      const members = group.map((each) => blockKeys.get(each.key)!);
      const isOthersAtWork = tasks.some((task) => task.repo === members[0].repo && !members.includes(task) && isAtWork(task));
      const isHeld = now < windowEnd && isOthersAtWork;
      for (const each of group) replaced.set(each, null);
      if (!isHeld) replaced.set(group[0], group.length === 1 ? group[0] : groupNotice(group, members));
    }
  }
  return pending.flatMap((each) => (replaced.has(each) ? (replaced.get(each) ?? []) : [each]));
}

/** One notice for the blocks of one cause: keyed by the first, covering the others' keys. */
function groupNotice(group: readonly Notice[], members: readonly TaskView[]): Notice {
  const title = `${members.length} tasks are blocked by one cause: ${members.map((task) => short(task.id)).join(", ")}`;
  const [first] = group;
  const grouped = notice(first.key, first.origin, title, () => blockedTasksCard(members, title));
  return { ...grouped, needsAnswer: group.some((each) => each.needsAnswer), covers: group.slice(1).map((each) => each.key), at: group.at(-1)!.at, plan: first.plan };
}

const WAVE_STAGE_EVENTS: Partial<Record<WaveView["stage"], string>> = {
  blocked: "is blocked",
  merged: "was merged",
};

/** The events a supervisor's action appends with no runner: they do not make an interrupted wave a new event. */
const SUPERVISOR_EVENTS: readonly string[] = ["update", "contract"];

/** The keys of the wave's tasks whose state changed since its last notice (`noticedAt`); undefined before the first. */
function changedTaskKeys({ view, noticedAt }: NoticeWave, tasks: readonly TaskView[]): ReadonlySet<string> | undefined {
  if (noticedAt === undefined) return undefined;
  const changedIds = new Set(tasks.filter((task) => task.at !== null && Date.parse(task.at) > noticedAt).map((task) => task.id));
  return new Set(view.tasks.filter((task) => task.taskId !== null && changedIds.has(task.taskId)).map((task) => task.key));
}

export function waveNotice(
  { view, events }: NoticeWave,
  origin: string,
  interruptedTasks: readonly TaskView[] = [],
  endedMilestone: readonly WaveView[] = [],
  changed?: ReadonlySet<string>,
): Notice | null {
  let event: string;
  let n: number | string;
  let what: string;
  // The event the key names; a key without one event (interrupted, unreachable, never) has the wave's latest.
  let stateIndex = events.length - 1;
  if (view.interrupted) {
    [event, n, what] = ["interrupted", events.findLastIndex((entry) => !SUPERVISOR_EVENTS.includes(entry.kind)) + 1, "was interrupted"];
  } else if (view.stage === "building" && view.stuck) {
    // The keys, not a log index: the runner's `stage` event naming them lands after the task state that made them so.
    [event, n, what] = ["unreachable", unreachableTasks(view.tasks).join(","), "has tasks that can never start"];
  } else if (view.stage === "queued" && view.stuck) {
    // Not the stage event's index: the core may judge it stuck before its `queued` event saying why lands.
    [event, n, what] = ["never", view.after.join(","), "can never start"];
  } else {
    // A cancel is said when it ends a milestone, or carries a detail because the factory cancelled it.
    // A cancel by the supervisor writes no detail and stays unsaid.
    const isSaidCancel = view.stage === "cancelled" && (endedMilestone.length > 0 || view.detail !== null);
    const said = isSaidCancel ? "was cancelled" : WAVE_STAGE_EVENTS[view.stage];
    if (said === undefined) return null;
    stateIndex = events.findLastIndex((entry) => entry.kind === "stage");
    [event, n, what] = [view.stage, stateIndex, said];
  }
  // Its interrupted tasks are named here, not in notices of their own (`pendingNotices`): `waves.retry` retries them.
  const named = interruptedTasks.map((task) => `${view.tasks.find((entry) => entry.taskId === task.id)?.key ?? "a task"} (${short(task.id)})`);
  const title = `wave ${view.tag} ${what}`;
  const tone = event === "merged" || event === "cancelled" ? "quiet" : "attention";
  const isInforming = tone === "quiet" && endedMilestone.length === 0;
  const notify = isInforming ? lineNotice : notice;
  const stateNotice = notify(`wave:${view.id}:${event}:${n}`, origin, title, () => {
    const built = waveNoticeCard(view, title, tone, changed);
    return named.length === 0 ? built : { ...built, rows: [{ label: "interrupted tasks", text: `${named.join(", ")}: waves.retry retries them` }, ...(built.rows ?? [])] };
  });
  return stamped(stateNotice, view.plan, events[stateIndex]?.at);
}

/** Minutes without a write before the silence of an agent at work (`silentSince`) is a notice. */
const SILENT_MINUTES = 20;

/**
 * The notice of an agent at work that wrote nothing for `SILENT_MINUTES`, one per silence (keyed by its last write).
 * Nothing is stopped: the supervisor decides.
 */
function silenceNotice(id: string, silentSince: string | null, origin: string, what: (minutes: number) => string, build: (title: string) => FactoryCard): Notice | null {
  if (silentSince === null) return null;
  const minutes = Math.floor((Date.now() - Date.parse(silentSince)) / 60_000);
  if (minutes < SILENT_MINUTES) return null;
  const title = what(minutes);
  return { ...notice(`${id}:silent:${silentSince}`, origin, title, () => build(title)), needsAnswer: true };
}

/** One notice per `contract` event of a wave declared with tasks (`contracts.apply` changed a contract its done tasks worked by). */
function contractNotices({ view, events }: NoticeWave, origin: string): Notice[] {
  return events.flatMap((entry, index) => {
    if (entry.kind !== "contract") return [];
    const { name, changes, done } = entry as { kind: "contract"; name: string; changes: ContractChange[]; done: string[] };
    if (done.length === 0) return [];
    return [stamped(lineNotice(`wave:${view.id}:contract:${index}`, origin, `contract ${name} changed`, () => contractCard(view, name, changes, done)), view.plan, entry.at)];
  });
}

/**
 * The messages and contract changes no orchestrator turn will read: its wave's tasks are merged (reviewing, merging). A final wave is left out: old logs hold untold events of waves long merged.
 */
function unreadNotices({ view, events }: NoticeWave, origin: string): Notice[] {
  if (!waveTasksMerged(view.stage) || waveFinal(view.stage)) return [];
  const log = events as readonly WaveEvent[];
  const messageIndices = log.flatMap((event, index) => (event.kind === "message" ? [index] : []));
  const untold = untoldMessages(log);
  const title = `message to the orchestrator of wave ${view.tag}, which takes no turn while the wave is ${view.stage}`;
  const messages = untold.map(({ text }, position) => {
    const index = messageIndices[messageIndices.length - untold.length + position];
    const message = { ...notice(`wave:${view.id}:message:${index}`, origin, title, () => card("wave", "attention", title, { tag: view.tag, id: short(view.id), text }), { withText: true }), startsTurn: true as const };
    return stamped(message, view.plan, log[index].at);
  });
  const done = view.tasks.filter((task) => task.state === "done").map((task) => task.key);
  const contracts = untoldContractChanges(log, view.id).flatMap((event) => {
    if (onlyAdds(event.changes)) return [];
    const { name, changes } = event;
    return [stamped(lineNotice(`wave:${view.id}:contract:${log.indexOf(event)}`, origin, `contract ${name} changed`, () => contractCard(view, name, changes, done)), view.plan, event.at)];
  });
  return [...messages, ...contracts];
}

/** The notice key of the orchestrator's last own question that no `message` event follows. */
export function orchestratorQuestionKey(waveId: string, events: readonly { kind: string }[]): string | undefined {
  const index = openOrchestratorQuestionIndex(events);
  return index === -1 ? undefined : `wave:${waveId}:note:${index}`;
}

/** A wave note that needs the supervisor: the wave as its notice shows it, the note verbatim as text. */
function attentionCard(view: WaveView, changed: ReadonlySet<string> | undefined, title: string, text: string, next?: string): FactoryCard {
  const built = waveNoticeCard(view, title, "attention", changed);
  const nextRows = next === undefined ? [] : [{ label: "next", text: next }];
  return { ...built, text, rows: [...(built.rows ?? []), ...nextRows] };
}

/**
 * The reviewer's word to the supervisor: its `note` events and the `fix:` tasks it started, information each.
 * The orchestrator's questions ask for an answer; its ordering of the wave (`update` with `why`) is quiet; the
 * factory's automatic retry of a wave blocked by gates is one line.
 */
function reviewerNotices({ view, events }: NoticeWave, origin: string, openTaskIds: ReadonlySet<string>, landedPlans: ReadonlySet<string>, changed: ReadonlySet<string> | undefined): Notice[] {
  const noticesOf = (entry: NoticeWave["events"][number], index: number): Notice[] => {
    if (entry.kind === "note") {
      const { text, taskId, to, by, card: noteCard } = entry as { kind: "note"; text: string; taskId: string | null; to?: string; by?: "orchestrator" | "plan" | "plan_failed" | "retry"; card?: FactoryCard };
      if (by === "plan") {
        // A landing note from before notes carried the plan's card was delivered already.
        if (noteCard === undefined) return [];
        const planCard = noteCard;
        const details = view.plan === null ? {} : { details: `plans.report plan=${view.plan}` };
        return [{ ...notice(`wave:${view.id}:note:${index}`, origin, planCard.title, () => planCard, details), startsTurn: true }];
      }
      if (by === "plan_failed") {
        const title = `plans.finish of wave ${view.tag}'s plan did not land`;
        return [{ ...notice(`wave:${view.id}:note:${index}`, origin, title, () => attentionCard(view, changed, title, text)), needsAnswer: !landedPlans.has(view.plan ?? "") }];
      }
      if (by === "orchestrator" && taskId === null) {
        const title = `the orchestrator of wave ${view.tag} asks: answer it with waves.message`;
        const needsAnswer = !isAnsweredAt(events, index) && !waveFinal(view.stage);
        return [{ ...notice(`wave:${view.id}:note:${index}`, origin, title, () => attentionCard(view, changed, title, text, "waves.message"), { withText: true }), needsAnswer }];
      }
      if (by === "orchestrator") {
        const title = `the orchestrator of wave ${view.tag} passes on the question of task ${short(taskId)}: answer it with tasks.message`;
        // A done task refuses tasks.message: the question is closed, a reminder would repeat it forever.
        const needsAnswer = taskId !== null && openTaskIds.has(taskId) && !waveFinal(view.stage);
        return [{ ...notice(`wave:${view.id}:note:${index}`, origin, title, () => attentionCard(view, changed, title, text, "tasks.message"), { withText: true }), needsAnswer }];
      }
      if (by === "retry") {
        const title = `wave ${view.tag} retried by the factory: ${text}`;
        return [lineNotice(`wave:${view.id}:note:${index}`, origin, title, () => card("wave", "quiet", title, { tag: view.tag, id: short(view.id) }))];
      }
      if (to !== undefined) {
        const title = `task ${short(taskId ?? "")} of wave ${view.tag} hands over to task ${to}, which has ended: route it`;
        return [notice(`wave:${view.id}:note:${index}`, origin, title, () => card("wave", "attention", title, { tag: view.tag, id: short(view.id), text }), { withText: true })];
      }
      const title = `the reviewer of wave ${view.tag} notes${taskId === null ? "" : ` (reviewing task ${short(taskId)})`}`;
      return [notice(`wave:${view.id}:note:${index}`, origin, title, () => card("wave", "quiet", title, { tag: view.tag, id: short(view.id), text }))];
    }
    if (entry.kind !== "tasks" || (entry as { by?: string }).by !== "reviewer") return [];
    const { tasks } = entry as { kind: "tasks"; tasks: { key: string; title: string }[] };
    const title = `the reviewer of wave ${view.tag} started ${tasks.length === 1 ? "a fix task" : `${tasks.length} fix tasks`}`;
    return [lineNotice(`wave:${view.id}:fix:${index}`, origin, title, () => card("wave", "quiet", title, { tag: view.tag, id: short(view.id), rows: tasks.map((task) => ({ label: task.key, text: task.title })) }))];
  };
  return events.flatMap((entry, index) => noticesOf(entry, index).map((each) => stamped(each, view.plan, entry.at)));
}

/** The one key of a scout's report, whoever delivers it. */
export function scoutNoticeKey(id: string): string {
  return `scout:${id}:report`;
}

/**
 * The notices of the events in `tasks`, `waves` and the items of the namespaces (`looked`, by namespace name: `scouts`,
 * `gates` the gate proofs, `plans` the ended `hooks.after_land` runs, `landedPlans` the stores of plans that landed: their failed-landing notes need no answer), delivered or not: waves first, then tasks, then
 * each namespace's by `namespaceNotices` (none without it).
 * `receiver`: the session the notices of origin-less waves and tasks go to (a plan's, contract supervisor-notice-routing); null: they go to nobody.
 */
export function pendingNotices(
  tasks: readonly TaskView[],
  waves: readonly NoticeWave[],
  looked: LookedItems = {},
  receiver: string | null = null,
  namespaceNotices: NamespaceNotices = () => [],
): Notice[] {
  const notices: Notice[] = [];
  const openTaskIds = new Set(tasks.filter((task) => task.state === null || !isFinal(task.state)).map((task) => task.id));
  const landedPlans = new Set(looked.landedPlans as readonly string[] | undefined);
  const stages = new Map(waves.map((wave) => [wave.view.id, wave.view.stage]));
  const orchestratedWaves = new Map(waves.filter((wave) => wave.view.goal !== undefined).map((wave) => [wave.view.id, wave]));
  const interruptedWaves = new Set(waves.filter((wave) => wave.view.interrupted).map((wave) => wave.view.id));
  for (const wave of waves) {
    const { view } = wave;
    const origin = view.origin ?? receiver;
    if (origin === null) continue;
    const interruptedTasks = view.interrupted ? tasks.filter((task) => task.wave === view.id && task.interrupted && !task.running) : [];
    // A merge or cancel is information; the one that ends its milestone (the waves of the session under the same tag prefix) tells the supervisor.
    const milestone = waves.map((other) => other.view).filter((other) => other.origin === view.origin && other.repo === view.repo && other.tag.startsWith(tagPrefix(view.tag)));
    const endsMilestone = waveFinal(view.stage) && milestoneEnded(milestone.map((other) => other.stage));
    // A plan's milestone wakes through the plan's own note once it lands; a plan-less milestone has no other signal.
    const wakesForMilestone = endsMilestone && view.plan === null;
    const changed = changedTaskKeys(wave, tasks);
    const notice = waveNotice(wave, origin, interruptedTasks, wakesForMilestone ? milestone : [], changed);
    // A rejection or failed suites of an orchestrated wave go to its orchestrator first (`wave-runner.ts`).
    const awaitsOrchestrator = awaitsWaveRuling(view.stage, orchestratedWaves.has(view.id), wave.events as readonly WaveEvent[]);
    notices.push(...(orchestratedWaves.has(view.id) ? unreadNotices(wave, origin) : contractNotices(wave, origin)), ...reviewerNotices(wave, origin, openTaskIds, landedPlans, changed));
    if (notice !== null && !awaitsOrchestrator) notices.push({ ...notice, needsAnswer: waveNeedsAttention(wave), ...(wakesForMilestone ? { startsTurn: true as const } : {}) });
    const silent = silenceNotice(`wave:${view.id}`, view.silentSince, origin, (minutes) => `the reviewer of wave ${view.tag} silent for ${minutes} min: waves.cancel ends the wave, or wait`, (title) => waveNoticeCard(view, title, "attention", changed));
    if (silent !== null) notices.push(silent);
  }
  for (const task of tasks) {
    const origin = task.origin ?? receiver;
    if (origin === null) continue;
    // A wave's task speaks only while its wave builds; an unknown (removed) wave says nothing either.
    if (task.wave !== null && stages.get(task.wave) !== "building") continue;
    // An interrupted wave's one notice names its interrupted tasks: none of their own.
    if (task.wave !== null && task.interrupted && interruptedWaves.has(task.wave)) continue;
    // A coder's question in an orchestrated wave goes to the orchestrator; the supervisor hears of it when the orchestrator passes it on.
    const orchestrated = task.wave === null ? undefined : orchestratedWaves.get(task.wave);
    if (task.state === "waiting_answer" && !task.interrupted && orchestrated !== undefined) continue;
    // So does a block after its rounds, until the orchestrator has ruled on it.
    const key = orchestrated?.view.tasks.find((entry) => entry.taskId === task.id)?.key;
    if (orchestrated !== undefined && key !== undefined && isRoundsBlock(task) && awaitsRuling(orchestrated.events as readonly WaveEvent[], key, task.at ?? "")) continue;
    const notice = taskNotice(task, origin);
    if (notice !== null) notices.push({ ...notice, needsAnswer: needsAttention(task) });
    const silent = silenceNotice(`task:${task.id}`, task.silentSince, origin, (minutes) => `task ${short(task.id)} silent for ${minutes} min: tasks.message to nudge it, tasks.cancel, tasks.retry`, (title) => taskCard(task, title, "attention"));
    if (silent !== null) notices.push(silent);
  }
  notices.push(...namespaceNotices(looked));
  return notices;
}

/** One quiet line to `origin` about work it did not cause: it never starts a turn; the key holds the receiving session. */
export function peerNote(origin: string, event: string, line: string): Notice {
  return notice(`peer:${origin}:${event}`, origin, line, () => card("action", "quiet", line));
}

/** Whether `notice` only informs of a state older than the session's last turn (`lastTurnAt`): it arrives folded. */
export function isFoldable(notice: Notice, lastTurnAt: string | null): boolean {
  if (lastTurnAt === null || notice.at === undefined) return false;
  const isInforming = !notice.needsAnswer && notice.startsTurn === undefined;
  return isInforming && Date.parse(notice.at) < Date.parse(lastTurnAt);
}

/** `wave <tag>` or `task <short id>`: what a wave's or task's notice concerns, as its card names it. */
function noticeSubject({ key, card: { tag, id } }: Notice): string {
  return key.startsWith("wave:") ? `wave ${tag}` : `task ${id}`;
}

/** One quiet line per plan (null: no plan) for the `folded` notices: how many, the waves and tasks they concern, where the details are. */
export function foldedNotices(origin: string, folded: readonly Notice[]): Notice[] {
  const byPlan = Map.groupBy(folded, (each) => each.plan ?? null);
  return [...byPlan].map(([plan, notices]) => {
    const subjects = [...new Set(notices.map(noticeSubject))];
    const owner = plan === null ? "work without a plan" : `plan ${planNameOf(plan)}`;
    const title = `${owner}: ${notices.length} ${notices.length === 1 ? "notice" : "notices"} of states before your last turn, folded (${subjects.join(", ")})`;
    const details = plan === null ? "waves.list" : `waves.list plan=${plan}`;
    return lineNotice(`folded:${notices[0].key}`, origin, title, () => card(plan === null ? "action" : "plan", "quiet", title, { rows: [{ label: "next", text: details }] }));
  });
}

/** A session's open work: each unfinished task's and wave's repository, target branch and start. */
export type OpenWork = { repo: string; branch: string | undefined; since: string }[];

export function openWork(tasks: readonly TaskView[], waves: readonly NoticeWave[]): OpenWork {
  return [
    ...waves.filter(({ view }) => !waveFinal(view.stage)).map(({ view }) => ({ repo: view.repo, branch: view.target, since: view.createdAt })),
    ...tasks.filter((task) => task.state === null || !isFinal(task.state)).map((task) => ({ repo: task.repo, branch: task.settings?.branch, since: task.createdAt })),
  ];
}

/**
 * What other sessions' work (`peers`: their tasks and wave files) did that `origin`'s `open` work on the same
 * repository should know: a merge into a branch its work targets (after that work began), another session's wave
 * blocked by `infra`, a contract of its `waves` changed by another session's `contracts.apply`.
 */
export function peerNotices(origin: string, open: OpenWork, waves: readonly NoticeWave[], peers: { tasks: readonly TaskView[]; waves: readonly WaveFile[] }): Notice[] {
  const movesTarget = (repo: string, branch: string, at: string) => open.some((work) => work.repo === repo && work.branch === branch && work.since < at);
  const moved = (branch: string, title: string, files: number | undefined, config: boolean | undefined) =>
    `${branch} moved: ${title}${files === undefined ? "" : ` (${files} files${config ? ", factory.yaml changed" : ""})`}`;
  const notes: Notice[] = [];
  for (const { fold, events } of peers.waves) {
    const { merge } = fold;
    if (merge !== null && movesTarget(fold.repo, fold.target, merge.at)) notes.push(peerNote(origin, `merge:${fold.id}`, moved(fold.target, fold.title, merge.files, merge.config)));
    if (fold.stage === "blocked" && fold.reason === "infra" && open.some((work) => work.repo === fold.repo)) {
      notes.push(peerNote(origin, `infra:${fold.id}:${events.findLastIndex((entry) => entry.kind === "stage")}`, `wave ${fold.tag} of another session is blocked (infra): ${fold.detail ?? ""}`));
    }
  }
  for (const task of peers.tasks) {
    if (task.merged !== null && task.settings !== null && movesTarget(task.repo, task.settings.branch, task.at ?? "")) {
      notes.push(peerNote(origin, `merge:${task.id}:${task.merged}`, moved(task.settings.branch, task.title, task.mergedFiles, task.mergedConfig)));
    }
  }
  for (const { view, events } of waves) {
    events.forEach((entry, index) => {
      if (entry.kind !== "contract") return;
      const { name, paths, by } = entry as { kind: "contract"; name: string; paths: string[]; by?: string };
      if (by !== undefined && by !== origin) notes.push(peerNote(origin, `contract:${view.id}:${index}`, `contract ${name} was changed by another session: ${paths.join(", ")}`));
    });
  }
  return notes;
}
