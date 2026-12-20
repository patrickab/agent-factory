import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CommandOptions, CommandResult } from "../base/run.ts";
import { REVIEW_BROWSER_SESSION_VALUE, REVIEW_PREVIEW_URL_VALUE, REVIEW_SCREENSHOTS_VALUE, runReviewBrowser, type BrowserCall } from "./review-browser.ts";

const PREVIEW_URL = "http://127.0.0.1:5173/app/";
const SESSION = "review-task1-2";
const screenshots = mkdtempSync(join(tmpdir(), "review-screenshots-"));
afterAll(() => rmSync(screenshots, { recursive: true, force: true }));

/** A faked agent-browser: records each argv and answers success. */
function fakeAgentBrowser() {
  const runs: string[][] = [];
  const exec = async (argv: string[], _options: CommandOptions): Promise<CommandResult> => {
    runs.push(argv);
    return { exitCode: 0, killed: false, timedOut: false, durationMs: 1, stdout: "", stdoutTruncated: false, output: "ok" };
  };
  return { runs, exec };
}

function reviewValues(previewUrl: string | undefined) {
  const values: Record<string, string | undefined> = {
    [REVIEW_PREVIEW_URL_VALUE]: previewUrl,
    [REVIEW_BROWSER_SESSION_VALUE]: SESSION,
    [REVIEW_SCREENSHOTS_VALUE]: screenshots,
  };
  return (name: string) => values[name];
}

const flagValue = (argv: string[], flag: string) => argv[argv.indexOf(flag) + 1];

describe("runReviewBrowser", () => {
  test.each<[string, BrowserCall]>([
    ["another origin", { command: "open", args: ["https://example.com/"] }],
    ["another port of the preview host", { command: "open", args: ["http://127.0.0.1:9999/"] }],
    ["a protocol-relative URL", { command: "open", args: ["//example.com/x"] }],
    ["a global flag", { command: "snapshot", args: ["--session", "other"] }],
  ])("refuses %s before agent-browser runs", async (_case, call) => {
    const { runs, exec } = fakeAgentBrowser();
    await expect(runReviewBrowser(call, reviewValues(PREVIEW_URL), exec, process.cwd())).rejects.toThrow();
    expect(runs).toEqual([]);
  });

  test("refuses every call without a preview URL value", async () => {
    const { runs, exec } = fakeAgentBrowser();
    await expect(runReviewBrowser({ command: "snapshot" }, reviewValues(undefined), exec, process.cwd())).rejects.toThrow();
    expect(runs).toEqual([]);
  });

  test("resolves an opened path against the preview URL", async () => {
    const { runs, exec } = fakeAgentBrowser();
    await runReviewBrowser({ command: "open", args: ["settings?tab=2"] }, reviewValues(PREVIEW_URL), exec, process.cwd());
    expect(runs[0]).toContain("http://127.0.0.1:5173/app/settings?tab=2");
  });

  test("every run carries the review's session and the preview host as allowed domain", async () => {
    const { runs, exec } = fakeAgentBrowser();
    const value = reviewValues(PREVIEW_URL);
    const calls: BrowserCall[] = [{ command: "open", args: ["/"] }, { command: "click", args: ["@e1"] }, { command: "snapshot", args: ["-i"] }, { command: "screenshot" }];
    for (const call of calls) await runReviewBrowser(call, value, exec, process.cwd());
    expect(runs).toHaveLength(calls.length);
    for (const argv of runs) {
      expect(flagValue(argv, "--session")).toBe(SESSION);
      expect(flagValue(argv, "--allowed-domains")).toBe("127.0.0.1");
    }
  });
});
