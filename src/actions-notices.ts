/**
 * The notices namespace: the notifier's look in the core (contract plugin-calls). `notices.pending` claims what is due
 * to a session and answers it with what the plugin draws and watches; `notices.claim` claims a waited scout's report.
 * - Every answered notice was claimed here (`claimNotices`, one compare-and-append): a key reaches one session once,
 *   across sessions, processes and restarts. The plugin sends what it is answered and keeps no notice of its own
 * - A look that claims interrupted work answers those retries only: the plugin retries each through its own
 *   `factoryCall` and looks again, so the retried work is read afresh
 * - What only the plugin process knows comes in as params and goes back in the answer: the records it skips (final and
 *   delivered), the scouts it waits for, the settings it saw last, the factory checkout's first new head
 * - Informing wave and task notices older than `lastTurnAt` come folded, one line per plan, before the others
 * - Neither action has a view: no role's `factory` tool offers them
 */
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { action, namespace } from "./action.ts";
import { callerKey } from "./agent-runs.ts";
import { card, notice as buildNotice } from "./cards.ts";
import { proofsDir, proofsOf } from "./gates-prove.ts";
import { endedLandHooksOf, landHooksDir } from "./land-hook.ts";
import { claimNotices, readDelivered, type Sending } from "./notified.ts";
import { foldedNotices, isFoldable, openWork, peerNote, peerNotices, pendingNotices, scoutNoticeKey, type Notice, type NoticeWave } from "./notify.ts";
import { isPlanLanded } from "./plan-store.ts";
import { architectNoticePlans } from "./plan-views.ts";
import { scoutDirs, scoutsDir, scoutView, type ScoutView } from "./scouts.ts";
import { settingsPath } from "./settings.ts";
import { isFinal } from "./state.ts";
import { memoryStoreRoot } from "./store.ts";
import type { TaskView } from "./task-views.ts";
import { tasksDir } from "./tasks.ts";
import { fileStamp, ifMissing, isRecord, short } from "./util.ts";
import type { TreeInput } from "./view-rows.ts";
import { waveFinal } from "./wave-record.ts";
import { wavePath, wavesDir } from "./wave-store.ts";
import { noticeInputs } from "./wave-views.ts";

/** Each repository's stored settings as a session last saw them: JSON by key. */
type SeenSettings = Record<string, Record<string, string>>;

/** Interrupted work a look claimed a retry for; `notice` is sent once the retry is made. */
type Retry = { action: "waves.retry" | "tasks.retry"; id: string; notice: Notice };

/** What a session's look reads from the plugin process. */
type LookRequest = {
  origin: string;
  repo: string | null;
  lastTurnAt: string | null;
  factoryHead: string | null;
  skip: { tasks: ReadonlySet<string>; waves: ReadonlySet<string>; peers: ReadonlySet<string>; scouts: ReadonlySet<string> };
  settings: SeenSettings;
};

/**
 * `notices.pending`'s answer.
 * - `notices`: claimed, in sending order; the last starts a turn when one of them needs an answer
 * - `tasks`: the tasks read, `isFinal` as read; `settled`: the waves final and delivered (read now or skipped and still
 *   there) and the peers' tasks final when read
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

async function lookNotices(request: LookRequest): Promise<NoticeLook> {
  const { origin, skip } = request;
  const { tasks, waves, ended, maps, peers, plans, others, brainstorm } = await noticeInputs(origin, skip, request.repo);
  const watch = {
    dirs: [tasksDir(), wavesDir(), join(scoutsDir(), callerKey({ kind: "session", id: origin })), proofsDir(), landHooksDir()],
    brainstorm: brainstorm === null ? null : join(memoryStoreRoot(), brainstorm.store, "run"),
  };
  const taskFiles = tasks.map((task) => ({ id: task.id, sessionId: task.sessionId, sessionPath: task.sessionPath, isFinal: isTaskFinal(task) }));
  const tree: TreeInput = { waves, ended, plans, maps, others, brainstorm };
  // Every look, not only the first: work interrupted while the session runs is retried too.
  const retries = await claimRetries(origin, tasks, waves);
  if (retries.length > 0) {
    return { retries, notices: [], tree, tasks: taskFiles, settled: { waves: [], peers: [] }, scouts: { open: [], reported: [] }, watch, settings: request.settings };
  }
  const landedPlans = await landedPlansOf(waves);
  const delivered = await readDelivered();
  const scouts = await scoutsOf(origin, skip.scouts, delivered);
  const open = openWork(tasks, waves);
  const settings = await settingsNotes(origin, new Set(open.map((work) => work.repo)), request.settings);
  const factoryNote = request.factoryHead === null ? [] : [peerNote(origin, `factory:${request.factoryHead}`, "the factory was updated: its tool runs the new code; the notices, the widget and the tool's schema stay old until this session reloads")];
  const looked = { scouts: scouts.open.map((scout) => scout.view), gates: await proofsOf(origin), plans: await endedLandHooksOf(origin), brainstorm: await architectNoticePlans(origin), landedPlans };
  // First: a look's last message starts its turn, a peer note never does.
  const all = [...peerNotices(origin, open, waves, peers), ...settings.notes, ...factoryNote, ...pendingNotices(tasks, waves, looked, origin)];
  const claimed = await claimNotices(all.filter((notice) => !delivered.has(notice.key)));
  // Only this session's claims are folded: a racing session's are its own to deliver.
  const folded = claimed.filter((notice) => isFoldable(notice, request.lastTurnAt));
  const complete = claimed.filter((notice) => !folded.includes(notice));
  const keys = new Set(all.map((notice) => notice.key));
  // Claimed here or by a racing session: delivered either way.
  const newlyReported = scouts.open.filter((scout) => keys.has(scoutNoticeKey(scout.view.id))).map((scout) => scout.view.id);
  const finalWaves = waves.filter((wave) => waveFinal(wave.view.stage)).map((wave) => wave.view.id);
  const keptWaves = [...skip.waves].filter((id) => existsSync(wavePath(id)));
  return {
    retries: [],
    notices: [...foldedNotices(origin, folded), ...complete],
    tree,
    tasks: taskFiles,
    settled: { waves: [...finalWaves, ...keptWaves], peers: peers.tasks.filter(isTaskFinal).map((task) => task.id) },
    scouts: { open: scouts.open.map((scout) => ({ id: scout.view.id, dir: scout.dir })), reported: [...scouts.reported, ...newlyReported] },
    watch,
    settings: settings.settings,
  };
}

const IDS = { type: "array", items: { type: "string" } } as const;

export const NOTICES = namespace({
  name: "notices",
  actions: {
    "notices.pending": action({
      summary: "Claim and answer the notices due to a Pi session: the notifier's look",
      help: [
        "- `origin`: the session; `repo`: its primary checkout, whose origin-less plan waves report to it",
        "- `lastTurnAt`: informing notices of older states come folded; `factoryHead`: the factory checkout's first commit past the loaded one",
        "- `skip`: ids not read again (final tasks and waves, settled peers' tasks, reported and waited scouts); `settings`: each repository's settings as last answered",
        "- Answers `{retries, notices, tree, tasks, settled, scouts, watch, settings}`: every notice answered is claimed, so no other call answers it again",
      ].join("\n"),
      params: {
        origin: { type: "string", minLength: 1 },
        repo: { type: "string" },
        lastTurnAt: { type: "string" },
        factoryHead: { type: "string" },
        skip: { type: "object", properties: { tasks: IDS, waves: IDS, peers: IDS, scouts: IDS } },
        settings: { type: "object" },
      },
      required: ["origin"],
      mutates: true,
      run: async (params) =>
        lookNotices({
          origin: params.origin,
          repo: params.repo ?? null,
          lastTurnAt: params.lastTurnAt ?? null,
          factoryHead: params.factoryHead ?? null,
          skip: { tasks: new Set(params.skip?.tasks), waves: new Set(params.skip?.waves), peers: new Set(params.skip?.peers), scouts: new Set(params.skip?.scouts) },
          // The plugin hands back what the last answer held.
          settings: (params.settings ?? {}) as SeenSettings,
        }),
    }),
    "notices.claim": action({
      summary: "Claim a waited scout's report notice for a session",
      help: "- Answers `{claimed}`: true only for the call that claimed the key; false when it was delivered already (as a factory report)",
      params: { origin: { type: "string", minLength: 1 }, scout: { type: "string", minLength: 1 } },
      required: ["origin", "scout"],
      mutates: true,
      run: async (params) => {
        const claimed = await claimNotices([{ key: scoutNoticeKey(params.scout) }]);
        return { claimed: claimed.length > 0 };
      },
    }),
  },
});
