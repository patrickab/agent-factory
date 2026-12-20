/**
 * The notifier's look (`lookNotices`, `notices.pending`): what is due to a Pi session claimed and answered with what
 * the plugin draws and watches.
 * - Every answered notice was claimed here (`claimNotices`, one compare-and-append): a key reaches one session once,
 *   across sessions, processes and restarts
 * - A look that claims interrupted work answers those retries only: the plugin retries each and looks again
 * - What only the plugin process knows comes in the request and goes back in the answer: the records it skips (final
 *   and delivered), the settings it saw last
 * - Informing wave and task notices older than `lastTurnAt` come folded, one line per plan, before the others
 * - Each wave carries when its last notice was sent (`noticedAt`, from `notified.jsonl`): its next shows what changed since
 * - Blocks of one cause are grouped among the notices not delivered yet (`groupBlockedTasks`); a held group comes in a
 *   later look
 */
import { readFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { callerKey } from "../agents/agent-runs.ts";
import { notice as buildNotice } from "../views/cards.ts";
import { card } from "../base/card.ts";
import { proofsDir, proofsOf } from "../wave/gates-prove.ts";
import { endedLandHooksOf, landHooksDir } from "../task/land-hook.ts";
import { claimNotices, readDelivered, type Sending } from "./notified.ts";
import { foldedNotices, groupBlockedTasks, isFoldable, openWork, peerNote, peerNotices, pendingNotices, scoutNoticeKey, type NamespaceNotices, type Notice, type NoticeWave } from "./notify.ts";
import { isPlanLanded } from "../plan/plan-store.ts";
import { architectNoticePlans } from "../plan/plan-views.ts";
import { scoutDirs, scoutsDir, scoutView, type ScoutView } from "../agents/scouts.ts";
import { settingsPath } from "../base/settings.ts";
import { isFinal } from "../task/state.ts";
import { memoryStoreRoot } from "../base/store.ts";
import type { TaskView } from "../task/task-views.ts";
import { tasksDir } from "../task/tasks.ts";
import { fileStamp, ifMissing, isRecord, short } from "../base/util.ts";
import type { TreeInput } from "../views/view-rows.ts";
import { waveFinal } from "../wave/wave-record.ts";
import { wavesDir } from "../wave/wave-store.ts";
import { noticeInputs } from "../views/tree-input.ts";

/** Each repository's stored settings as a session last saw them: JSON by key. */
export type SeenSettings = Record<string, Record<string, string>>;

/** Interrupted work a look claimed a retry for; `notice` is sent once the retry is made. */
type Retry = { action: "waves.retry" | "tasks.retry"; id: string; notice: Notice };

/** What a session's look reads from the plugin process. */
export type LookRequest = {
  origin: string;
  repo: string | null;
  lastTurnAt: string | null;
  skip: { tasks: ReadonlySet<string>; waves: ReadonlySet<string>; peers: ReadonlySet<string>; scouts: ReadonlySet<string> };
  settings: SeenSettings;
};

/**
 * `notices.pending`'s answer.
 * - `notices`: claimed, in sending order; the last starts a turn when one of them needs an answer
 * - `tasks`: the tasks read, `isFinal` as read; `settled`: the waves final and delivered (read now or skipped and still
 *   in the listing's scope; one that left it comes as its kept fold) and the peers' tasks final when read
 * - `scouts`: `open` not reported yet, `reported` delivered by now; `watch`: the dirs to watch besides session dirs
 */
type NoticeLook = {
  retries: Retry[];
  notices: Notice[];
  tree: TreeInput;
  tasks: { id: string; sessionId: string; sessionPath: string | null; isFinal: boolean }[];
  settled: { waves: string[]; peers: string[] };
  scouts: { open: { id: string; dir: string }[]; reported: string[] };
  watch: { dirs: string[]; brainstorm: string | null };
  settings: SeenSettings;
};

const isTaskFinal = (task: TaskView) => task.state !== null && isFinal(task.state);

/** The stores of the plans whose waves hold a failed-landing note and that landed since. */
async function landedPlansOf(waves: readonly NoticeWave[]): Promise<string[]> {
  const failed = waves.filter(({ events }) => events.some((event) => event.kind === "note" && (event as { by?: string }).by === "plan_failed"));
  const stores = [...new Set(failed.flatMap(({ view }) => (view.plan === null ? [] : [view.plan])))];
  const landed = await Promise.all(stores.map((store) => isPlanLanded(store)));
  return stores.filter((_store, index) => landed[index]);
}

/** When a notice of each wave was last sent (epoch ms), by wave id: its keys are `wave:<id>:...`. */
function waveNoticeTimes(delivered: ReadonlyMap<string, Sending>): Map<string, number> {
  const times = new Map<string, number>();
  for (const [key, sending] of delivered) {
    const [kind, waveId] = key.split(":");
    if (kind === "wave") times.set(waveId, Math.max(times.get(waveId) ?? 0, sending.last));
  }
  return times;
}

/** The interrupted waves and tasks of this look whose one retry this call claimed. */
async function claimRetries(origin: string, tasks: readonly TaskView[], waves: readonly NoticeWave[]): Promise<Retry[]> {
  const interruptedWaves = waves.filter((wave) => wave.view.interrupted);
  // `waves.retry` retries the interrupted tasks of its wave.
  const waveIds = new Set(interruptedWaves.map((wave) => wave.view.id));
  const interruptedTasks = tasks.filter((task) => task.interrupted && !(task.wave !== null && waveIds.has(task.wave)));
  const retries = [
    ...interruptedWaves.map((wave) => ({ action: "waves.retry" as const, id: wave.view.id, name: `wave ${wave.view.tag}` })),
    ...interruptedTasks.map((task) => ({ action: "tasks.retry" as const, id: task.id, name: `task ${short(task.id)}` })),
  ];
  const drafts = retries.map(({ action: retryAction, id, name }) => {
    const title = `${name} was interrupted; retried once`;
    return { key: `retry:${id}`, retry: { action: retryAction, id, notice: buildNotice(`retry:${id}`, origin, title, () => card("action", "quiet", title)) } };
  });
  return (await claimNotices(drafts)).map((draft) => draft.retry);
}

/** The keys another session (`by` in the file) changed in the settings of `repos` since `seen`; the settings as read now. */
async function settingsNotes(origin: string, repos: ReadonlySet<string>, seen: SeenSettings): Promise<{ notes: Notice[]; settings: SeenSettings }> {
  const notes: Notice[] = [];
  const settings: SeenSettings = { ...seen };
  for (const repo of repos) {
    const path = settingsPath(repo);
    const raw: unknown = Bun.YAML.parse(await ifMissing(readFile(path, "utf8"), ""));
    const { by, ...stored } = isRecord(raw) ? raw : {};
    const now = Object.fromEntries(Object.entries(stored).map(([key, value]) => [key, JSON.stringify(value)]));
    const before = seen[repo];
    settings[repo] = now;
    if (before === undefined || by === origin) continue;
    const changed = [...new Set([...Object.keys(before), ...Object.keys(now)])].filter((key) => before[key] !== now[key]);
    if (changed.length > 0) notes.push(peerNote(origin, `settings:${repo}:${fileStamp(path)}`, `the settings of ${basename(repo)} changed: ${changed.join(", ")}`));
  }
  return { notes, settings };
}

/** The origin's scouts not skipped; `reported` those whose report was delivered already. */
async function scoutsOf(origin: string, skip: ReadonlySet<string>, delivered: ReadonlyMap<string, Sending>): Promise<{ open: { view: ScoutView; dir: string }[]; reported: string[] }> {
  const open: { view: ScoutView; dir: string }[] = [];
  const reported: string[] = [];
  for (const dir of await scoutDirs({ kind: "session", id: origin })) {
    const id = basename(dir);
    if (skip.has(id)) continue;
    if (delivered.has(scoutNoticeKey(id))) {
      reported.push(id);
      continue;
    }
    const view = await scoutView(dir).catch(() => undefined);
    if (view !== undefined) open.push({ view, dir });
  }
  return { open, reported };
}

/** `notices.pending`: what is due to a session claimed, with what the plugin draws and watches. */
export async function lookNotices(request: LookRequest, namespaceNotices: NamespaceNotices): Promise<NoticeLook> {
  const { origin, skip } = request;
  const { tasks, waves, tree, settled, peers } = await noticeInputs(origin, skip, request.repo);
  const { brainstorm } = tree;
  const watch = {
    dirs: [tasksDir(), wavesDir(), join(scoutsDir(), callerKey({ kind: "session", id: origin })), proofsDir(), landHooksDir()],
    brainstorm: brainstorm === null ? null : join(memoryStoreRoot(), brainstorm.store, "run"),
  };
  const taskFiles = tasks.map((task) => ({ id: task.id, sessionId: task.sessionId, sessionPath: task.sessionPath, isFinal: isTaskFinal(task) }));
  // Every look, not only the first: work interrupted while the session runs is retried too.
  const retries = await claimRetries(origin, tasks, waves);
  if (retries.length > 0) {
    return { retries, notices: [], tree, tasks: taskFiles, settled: { waves: [], peers: [] }, scouts: { open: [], reported: [] }, watch, settings: request.settings };
  }
  const landedPlans = await landedPlansOf(waves);
  const delivered = await readDelivered();
  const noticeTimes = waveNoticeTimes(delivered);
  const noticedWaves: NoticeWave[] = waves.map((wave) => {
    const noticedAt = noticeTimes.get(wave.view.id);
    return noticedAt === undefined ? wave : { ...wave, noticedAt };
  });
  const scouts = await scoutsOf(origin, skip.scouts, delivered);
  const open = openWork(tasks, waves);
  const settings = await settingsNotes(origin, new Set(open.map((work) => work.repo)), request.settings);
  const looked = { scouts: scouts.open.map((scout) => scout.view), gates: await proofsOf(origin), plans: await endedLandHooksOf(origin), brainstorm: await architectNoticePlans(origin), landedPlans };
  // First: a look's last message starts its turn, a peer note never does.
  const all = [...peerNotices(origin, open, waves, peers), ...settings.notes, ...pendingNotices(tasks, noticedWaves, looked, origin, namespaceNotices)];
  const undelivered = all.filter((notice) => !delivered.has(notice.key));
  const claimed = await claimNotices(groupBlockedTasks(undelivered, tasks, Date.now()));
  // Only this session's claims are folded: a racing session's are its own to deliver.
  const folded = claimed.filter((notice) => isFoldable(notice, request.lastTurnAt));
  const complete = claimed.filter((notice) => !folded.includes(notice));
  const keys = new Set(all.map((notice) => notice.key));
  // Claimed here or by a racing session: delivered either way.
  const newlyReported = scouts.open.filter((scout) => keys.has(scoutNoticeKey(scout.view.id))).map((scout) => scout.view.id);
  const finalWaves = waves.filter((wave) => waveFinal(wave.view.stage)).map((wave) => wave.view.id);

  return {
    retries: [],
    notices: [...foldedNotices(origin, folded), ...complete],
    tree,
    tasks: taskFiles,
    settled: { waves: [...finalWaves, ...settled], peers: peers.tasks.filter(isTaskFinal).map((task) => task.id) },
    scouts: { open: scouts.open.map((scout) => ({ id: scout.view.id, dir: scout.dir })), reported: [...scouts.reported, ...newlyReported] },
    watch,
    settings: settings.settings,
  };
}
