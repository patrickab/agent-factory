import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ReviewPreview } from "../base/config.ts";
import { runCommand, type Exec } from "../base/run.ts";
import { recordedUiChecks, withTaskPreview, type PreviewState, type TaskPreviewRequest } from "./review-preview.ts";

const scratch = realpathSync(mkdtempSync(join(tmpdir(), "factory-review-preview-test-")));
const server = Bun.serve({ port: 0, fetch: () => new Response("preview") });
afterAll(() => {
  server.stop(true);
  rmSync(scratch, { recursive: true, force: true });
});

let folderCount = 0;
/** A slot folder with a start script of body `startBody` and a stop script that logs its task id. */
function previewFolder(startBody: string, readyTimeoutSeconds = 60): { folder: string; declaration: ReviewPreview } {
  const folder = join(scratch, `repo-${++folderCount}`);
  mkdirSync(folder);
  writeFileSync(join(folder, "start.sh"), `echo "$FACTORY_TASK_ID" > start.log\n${startBody}\n`);
  writeFileSync(join(folder, "stop.sh"), `echo "$FACTORY_TASK_ID" >> stop.log\n`);
  const declaration = { start: ["bash", "start.sh"], stop: ["bash", "stop.sh"], user_visible: ["src/frontend/**"], ready_timeout_s: readyTimeoutSeconds };
  return { folder, declaration };
}

/** The real command runner, with agent-browser (a CLI the factory does not own) faked: its closed sessions. */
function execWithFakeBrowser(): { exec: Exec; closedSessions: string[] } {
  const closedSessions: string[] = [];
  const exec: Exec = async (argv, options) => {
    if (argv[0] !== "agent-browser") return runCommand(argv, options);
    closedSessions.push(argv[argv.indexOf("--session") + 1]!);
    return { exitCode: 0, killed: false, timedOut: false, durationMs: 0, stdout: "", stdoutTruncated: false, output: "", pipesLeftOpen: false };
  };
  return { exec, closedSessions };
}

function request(folder: string, declaration: ReviewPreview, changed: string[]): TaskPreviewRequest {
  return { declaration, changed, taskId: "task-full-id", folder, session: "review-task-full-id-2", screenshots: join(folder, "..", `shots-${folderCount}`) };
}

const log = () => undefined;
const readLog = (folder: string, name: string) => readFileSync(join(folder, name), "utf8").trim();

describe("withTaskPreview", () => {
  test("a change outside the user-visible globs runs no preview", async () => {
    const { folder, declaration } = previewFolder(`echo ${server.url.href}`);
    const { exec } = execWithFakeBrowser();
    const preview = await withTaskPreview(request(folder, declaration, ["src/backend/api.ts"]), { exec, log }, async (state) => state);
    expect(preview).toBeNull();
    expect(existsSync(join(folder, "start.log"))).toBe(false);
    expect(existsSync(join(folder, "stop.log"))).toBe(false);
  });

  test("a ready preview hands its URL; the browser closes and stop runs after the review with the same task id", async () => {
    const { folder, declaration } = previewFolder(`echo "starting"\necho ${server.url.href}`);
    const { exec, closedSessions } = execWithFakeBrowser();
    let isStoppedDuringReview = true;
    const preview = await withTaskPreview(request(folder, declaration, ["src/frontend/list.tsx"]), { exec, log }, async (state) => {
      isStoppedDuringReview = existsSync(join(folder, "stop.log"));
      return state;
    });
    expect(preview?.isReady).toBe(true);
    expect(preview?.isReady && preview.url).toBe(server.url.href);
    expect(preview?.isReady && preview.values.FACTORY_REVIEW_PREVIEW_URL).toBe(server.url.href);
    expect(isStoppedDuringReview).toBe(false);
    expect(closedSessions).toEqual(["review-task-full-id-2"]);
    expect(readLog(folder, "start.log")).toBe("task-full-id");
    expect(readLog(folder, "stop.log")).toBe("task-full-id");
  });

  const notReadyCases = [
    { name: "a failing start", startBody: `echo "boom: port taken"\nexit 3`, readyTimeoutSeconds: 60, tail: "boom: port taken" },
    { name: "a timed-out start", startBody: `echo "still building"\nsleep 30`, readyTimeoutSeconds: 1, tail: "still building" },
  ];
  for (const { name, startBody, readyTimeoutSeconds, tail } of notReadyCases) {
    test(`${name} still runs stop and records not_checked checks carrying its output tail`, async () => {
      const { folder, declaration } = previewFolder(startBody, readyTimeoutSeconds);
      const { exec } = execWithFakeBrowser();
      const preview = await withTaskPreview(request(folder, declaration, ["src/frontend/list.tsx"]), { exec, log }, async (state) => state);
      expect(preview?.isReady).toBe(false);
      expect(readLog(folder, "stop.log")).toBe("task-full-id");
      const checks = recordedUiChecks(preview as PreviewState, ["the list shows every task"], []);
      expect(checks).toHaveLength(1);
      expect(checks?.[0]?.check).toBe("the list shows every task");
      expect(checks?.[0]?.result).toBe("not_checked");
      expect(checks?.[0]?.detail).toContain(tail);
    });
  }
});
