/**
 * The running preview around one task review (contracts review-preview, review-ui-checks): when the task's change
 * touches a `review_preview.user_visible` path, `start` runs in the reviewer's slot folder before the review and
 * `stop` after it; the reviewer gets the browser values only while the preview is ready.
 * - `stop` runs after every `start`, also a failed or timed-out one; the review's browser is closed before it
 * - `start` runs on the folder's packages refreshed first (`refreshSlotPackages`); a failed refresh fails the review
 * - Ready = `start` exited 0, its last non-empty stdout line is an http(s) URL, and one request to it answers < 500
 * - A UI review is never silently skipped: a preview that did not come up, or a verdict without a UI check, is
 *   recorded as `not_checked` checks (`recordedUiChecks`)
 * Used by the task review of `review-each.ts`; the browser values and their close are `task/review-browser.ts`'s.
 */
import { mkdir } from "node:fs/promises";
import type { UiCheck } from "../answers.ts";
import type { ReviewPreview } from "../base/config.ts";
import type { Exec } from "../base/run.ts";
import { errorText, oneLine } from "../base/util.ts";
import { refreshSlotPackages } from "../pool/pi-slots-folder.ts";
import { closeReviewBrowser, REVIEW_BROWSER_SESSION_VALUE, REVIEW_PREVIEW_URL_VALUE, REVIEW_SCREENSHOTS_VALUE } from "../task/review-browser.ts";

const READY_REQUEST_TIMEOUT_MS = 30_000;
const STOP_TIMEOUT_MS = 120_000;
const START_STDOUT_KEEP_CHARS = 64_000;
const REASON_TAIL_CHARS = 1_000;
const SERVER_ERROR_STATUS = 500;

/** The task review a preview runs for. */
export interface TaskPreviewRequest {
  declaration: ReviewPreview | undefined;
  /** The paths of the task's whole change against its base. */
  changed: readonly string[];
  taskId: string;
  /** The reviewer's slot folder: cwd of `start` and `stop`. */
  folder: string;
  /** This review's agent-browser session. */
  session: string;
  /** This review's screenshot directory, created once the preview is ready. */
  screenshots: string;
}

/** A user-visible review's preview: ready with its URL and the reviewer's browser values, or why not. */
export type PreviewState = { isReady: true; url: string; values: Record<string, string> } | { isReady: false; reason: string };

/** Whether a changed path matches one of the declared user-visible globs. */
export function isUserVisibleChange(userVisible: readonly string[], changed: readonly string[]): boolean {
  const globs = userVisible.map((pattern) => new Bun.Glob(pattern));
  return changed.some((path) => globs.some((glob) => glob.match(path)));
}

const tailOf = (output: string): string => output.trim().slice(-REASON_TAIL_CHARS);

/** The URL `start` printed as its last non-empty stdout line, null when that is no absolute http(s) URL. */
function printedUrl(stdout: string): URL | null {
  const lastLine = stdout.trim().split("\n").at(-1)?.trim() ?? "";
  if (!URL.canParse(lastLine)) return null;
  const url = new URL(lastLine);
  return url.protocol === "http:" || url.protocol === "https:" ? url : null;
}

/** Why the preview at `url` does not serve, null when one request answers below 500. */
async function unservedReason(url: URL): Promise<string | null> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(READY_REQUEST_TIMEOUT_MS), redirect: "manual" });
    return response.status < SERVER_ERROR_STATUS ? null : `the preview at ${url.href} answered ${response.status}`;
  } catch (error) {
    return `the preview at ${url.href} did not answer: ${errorText(error)}`;
  }
}

async function startPreview(exec: Exec, request: TaskPreviewRequest, declaration: ReviewPreview, env: Record<string, string>): Promise<PreviewState> {
  await refreshSlotPackages(request.folder);
  const timeoutMs = declaration.ready_timeout_s * 1000;
  const result = await exec(declaration.start, { cwd: request.folder, env, timeoutMs, maxStdoutChars: START_STDOUT_KEEP_CHARS });
  const tail = tailOf(result.output);
  if (result.timedOut) return { isReady: false, reason: `review_preview start timed out after ${declaration.ready_timeout_s} s: ${tail}` };
  if (result.exitCode !== 0) return { isReady: false, reason: `review_preview start exited ${result.exitCode}: ${tail}` };
  const url = result.stdoutTruncated ? null : printedUrl(result.stdout);
  if (url === null) return { isReady: false, reason: `review_preview start printed no preview URL as its last line: ${tail}` };
  const unserved = await unservedReason(url);
  if (unserved !== null) return { isReady: false, reason: unserved };
  await mkdir(request.screenshots, { recursive: true });
  const values = { [REVIEW_PREVIEW_URL_VALUE]: url.href, [REVIEW_BROWSER_SESSION_VALUE]: request.session, [REVIEW_SCREENSHOTS_VALUE]: request.screenshots };
  return { isReady: true, url: url.href, values };
}

/**
 * Runs `review` with the task's preview when its change is user-visible (null: no preview applies, today's review),
 * then closes the review's browser and stops the preview; a failing close or stop is logged, the verdict stays.
 */
export async function withTaskPreview<T>(request: TaskPreviewRequest, deps: { exec: Exec; log: (text: string) => void }, review: (preview: PreviewState | null) => Promise<T>): Promise<T> {
  const { declaration } = request;
  const isPreviewDue = declaration !== undefined && isUserVisibleChange(declaration.user_visible, request.changed);
  if (!isPreviewDue) return review(null);
  const env = { FACTORY_TASK_ID: request.taskId };
  try {
    const preview = await startPreview(deps.exec, request, declaration, env);
    deps.log(preview.isReady ? `review preview ready at ${preview.url}` : `review preview not ready: ${oneLine(preview.reason)}`);
    return await review(preview);
  } finally {
    await closeReviewBrowser(deps.exec, request.session).catch((error: unknown) => deps.log(`closing the review browser: ${errorText(error)}`));
    const stopped = await deps.exec(declaration.stop, { cwd: request.folder, env, timeoutMs: STOP_TIMEOUT_MS });
    if (stopped.exitCode !== 0) deps.log(`review_preview stop exited ${stopped.exitCode}: ${oneLine(tailOf(stopped.output))}`);
  }
}

/** The reviewer's instruction line on the preview; none when no preview applies. */
export function previewInstruction(preview: PreviewState | null): string[] {
  if (preview === null) return [];
  if (!preview.isReady) {
    return [`The change is user-visible but its preview did not come up, so the browser tool is refused and its UI checks are recorded as not checked: ${oneLine(preview.reason)}`];
  }
  return [`The change is user-visible and its preview runs at ${preview.url}: exercise the task's UI checks and its user-visible behaviour there with the browser tool, and list each check in ui_checks.`];
}

/**
 * The UI checks a task review records: the verdict's own without a preview; with one that did not come up, one
 * `not_checked` check per `ui` test (`uiProves`, else one on the change's user-visible behaviour) carrying the
 * reason; with a ready one whose verdict holds none, one `not_checked` check saying so. Absent: no UI review ran.
 */
export function recordedUiChecks(preview: PreviewState | null, uiProves: readonly string[], verdictChecks: readonly UiCheck[]): UiCheck[] | undefined {
  if (preview === null) return verdictChecks.length > 0 ? [...verdictChecks] : undefined;
  if (!preview.isReady) {
    const checks = uiProves.length > 0 ? uiProves : ["the change's user-visible behaviour"];
    return checks.map((check) => ({ check, result: "not_checked", detail: preview.reason }));
  }
  if (verdictChecks.length > 0) return [...verdictChecks];
  return [{ check: "the change's user-visible behaviour", result: "not_checked", detail: "the preview was ready but the reviewer ran no UI check" }];
}
