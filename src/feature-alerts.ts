/**
 * `alerts.check`: a desktop notification for what has needed an answer for 20 and again for 60 minutes, for when no
 * Pi session's notifier acts on it.
 * - No factory process runs while work waits for an answer (a resting runner exits): a systemd user timer
 *   (`systemd/factory-alerts.*`) runs this action every 5 minutes
 * - Open is the notifier's rule: `pendingNotices` still yields the notice with `needsAnswer`; an answered one is gone
 * - `notified.jsonl` holds `desktop:<notice key>`: its first line marks when a check first saw it open, later ones
 *   the alerts. Off: `desktop: false` in `<factoryHome>/alerts.yaml`
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { noticeInputs } from "./wave-views.ts";
import { feature, spec } from "./feature.ts";
import type { Handlers } from "./feature.ts";
import { claimNotices, readDelivered, releaseNotice } from "./notified.ts";
import { pendingNotices, type Notice } from "./notify.ts";
import { factoryHome } from "./settings.ts";
import { listTasks } from "./tasks.ts";
import { ifMissing, isRecord } from "./util.ts";
import { listWaves } from "./waves.ts";

/** Minutes open before each alert. */
const ALERT_AFTER_MINUTES = [20, 60];
const DESKTOP_PREFIX = "desktop:";
const NO_SENDER_KEY = `${DESKTOP_PREFIX}no-sender`;

type OpenQuestion = { notice: Notice; repo: string };
type Sender = (title: string, body: string) => Promise<void>;

export function alertsPath(): string {
  return join(factoryHome(), "alerts.yaml");
}

async function isDesktopEnabled(): Promise<boolean> {
  const raw: unknown = Bun.YAML.parse(await ifMissing(readFile(alertsPath(), "utf8"), ""));
  const desktop = isRecord(raw) ? raw.desktop : undefined;
  if (desktop !== undefined && typeof desktop !== "boolean") throw new Error(`${alertsPath()}: desktop must be true or false`);
  return desktop !== false;
}

/** `notify-send` when it is on PATH and a display session exists, else null. */
function desktopSender(): Sender | null {
  const hasDisplay = Boolean(process.env.DISPLAY || process.env.WAYLAND_DISPLAY);
  // The environment of now: Bun's own lookup and its children's default keep the one the process started with.
  const notifySend = Bun.which("notify-send", { PATH: process.env.PATH ?? "" });
  if (!hasDisplay || notifySend === null) return null;
  return async (title, body) => {
    const code = await Bun.spawn([notifySend, "--app-name=factory", title, body], { env: process.env }).exited;
    if (code !== 0) throw new Error(`notify-send exited with ${code}`);
  };
}

/** Every Pi session's notices that need an answer now, each with its repository. */
async function openQuestions(): Promise<OpenQuestion[]> {
  const origins = new Set([...(await listTasks()).map((record) => record.origin), ...(await listWaves()).map((file) => file.declaration.origin)]);
  const questions: OpenQuestion[] = [];
  for (const origin of origins) {
    if (origin === null) continue;
    const { tasks, waves } = await noticeInputs(origin);
    const repos = new Map<string, string>([...tasks.map((task) => [task.id, task.repo] as const), ...waves.map(({ view }) => [view.id, view.repo] as const)]);
    for (const notice of pendingNotices(tasks, waves)) {
      // Every key that needs an answer is `task:<id>:…` or `wave:<id>:…`.
      if (notice.needsAnswer) questions.push({ notice, repo: repos.get(notice.key.split(":")[1]) ?? "" });
    }
  }
  return questions;
}

/** Records the new open questions, then alerts each one due; answers the notice keys alerted. */
async function checkAlerts(): Promise<{ alerted: string[] }> {
  if (!(await isDesktopEnabled())) return { alerted: [] };
  const questions = await openQuestions();
  const delivered = await readDelivered();
  const now = Date.now();
  await claimNotices(questions.filter(({ notice }) => !delivered.has(DESKTOP_PREFIX + notice.key)).map(({ notice }) => ({ key: DESKTOP_PREFIX + notice.key })));
  const due = questions.flatMap((question) => {
    const seen = delivered.get(DESKTOP_PREFIX + question.notice.key);
    if (seen === undefined) return [];
    const openSince = Math.min(seen.first, delivered.get(question.notice.key)?.first ?? Infinity);
    const minutes = Math.round((now - openSince) / 60_000);
    const alertAfter = ALERT_AFTER_MINUTES[seen.count - 1];
    if (alertAfter === undefined || minutes < alertAfter) return [];
    return [{ ...question, key: DESKTOP_PREFIX + question.notice.key, sent: seen.count, minutes }];
  });
  if (due.length === 0) return { alerted: [] };
  const send = desktopSender();
  if (send === null) {
    if ((await claimNotices([{ key: NO_SENDER_KEY }])).length > 0) console.error("factory alerts: no notify-send or no display session; desktop alerts are not sent");
    return { alerted: [] };
  }
  const alerted: string[] = [];
  const failures: unknown[] = [];
  for (const alert of due) {
    if ((await claimNotices([alert])).length === 0) continue;
    try {
      await send(`factory: open for ${alert.minutes} min`, `${alert.notice.card.title} (${alert.notice.card.id}) in ${alert.repo}`);
      alerted.push(alert.notice.key);
    } catch (error) {
      await releaseNotice(alert.key);
      failures.push(error);
    }
  }
  if (failures.length > 0) throw new AggregateError(failures, "desktop alerts failed to send; they are retried by the next check");
  return { alerted };
}

export const ALERTS = feature({
  name: "alerts",
  actions: {
    "alerts.check": spec(
      { summary: "Send desktop notifications for notices left unanswered", help: [
        "- Run by a systemd user timer every 5 minutes; not offered in the factory tool",
        "- Alerts each notice that has needed an answer for 20, and again for 60 minutes, with notify-send",
        "- Off with `desktop: false` in `<factory home>/alerts.yaml`; nothing is sent without notify-send or a display session",
        "- Answers `{alerted: string[]}`: the notice keys alerted",
        "- Fails when a notification fails to send; those are retried by the next check",
      ].join("\n") },
      {},
      [],
      false,
    ),
  },
  get handlers(): Handlers {
    return { "alerts.check": checkAlerts };
  },
});
