import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseFindings, RATE_LIMIT_RETRIES, rateLimitError, readReviewerOutput, runReview, runRoleChild } from "./review.ts";
import type { CommandOptions, CommandResult } from "./run.ts";
import type { Finding, Task } from "./state.ts";

const line = (event: unknown) => JSON.stringify(event);
const verdictEnd = (findings: unknown, isError = false) =>
  line({ type: "tool_execution_end", toolName: "submit_verdict", isError, result: { details: { findings } } });
const assistantEnd = (usage: unknown) => line({ type: "message_end", message: { role: "assistant", usage } });

describe("parseFindings", () => {
  test("accepts findings, a missing line becomes null", () => {
    expect(parseFindings([{ file: "a.ts", severity: "minor", text: "typo" }, { file: "b.ts", line: 3, severity: "blocker", text: "crash" }])).toEqual([
      { file: "a.ts", line: null, severity: "minor", text: "typo" },
      { file: "b.ts", line: 3, severity: "blocker", text: "crash" },
    ]);
  });

  test.each([
    [{ findings: [] }],
    [["x"]],
    [[{ file: "", line: 1, severity: "minor", text: "t" }]],
    [[{ file: "a", line: 1.5, severity: "minor", text: "t" }]],
    [[{ file: "a", line: 1, severity: "critical", text: "t" }]],
    [[{ file: "a", line: 1, severity: "minor" }]],
  ])("rejects %j", (value) => {
    expect(typeof parseFindings(value)).toBe("string");
  });
});

describe("readReviewerOutput", () => {
  const finding: Finding = { file: "src/cart.js", line: 5, severity: "blocker", text: "off by one" };

  test("reads session id, the verdict and the summed usage", () => {
    const stdout = [
      line({ type: "session", id: "abc-123" }),
      assistantEnd({ input: 4, output: 100, cacheRead: 10, cacheWrite: 50, cost: { total: 0.001 } }),
      line({ type: "message_end", message: { role: "user", usage: { input: 999 } } }),
      assistantEnd({ input: 6, output: 20, cacheRead: 60, cacheWrite: 0, cost: { total: 0.002 } }),
      verdictEnd([finding]),
    ].join("\n");
    expect(readReviewerOutput(stdout)).toEqual({
      findings: [finding],
      sessionId: "abc-123",
      usage: { input: 10, output: 120, cacheRead: 70, cacheWrite: 50, cost: 0.003 },
    });
  });

  test("a rejected call is no verdict, the last valid call wins", () => {
    expect(readReviewerOutput(verdictEnd([finding], true)).findings).toBeNull();
    expect(readReviewerOutput([verdictEnd([finding]), verdictEnd([])].join("\n")).findings).toEqual([]);
    expect(readReviewerOutput([verdictEnd([]), verdictEnd("nonsense")].join("\n")).findings).toEqual([]);
  });

  test("no call and broken lines give no verdict", () => {
    const output = readReviewerOutput(`${line({ type: "session", id: "s1" })}\n{"type":"tool_execution_end","toolNa`);
    expect(output.findings).toBeNull();
    expect(output.sessionId).toBe("s1");
  });
});

const RATE_LIMIT_MESSAGE = '429 {"type":"error","error":{"type":"rate_limit_error","message":"This request would exceed the rate limit"}}';
const assistantError = (errorMessage: string) => line({ type: "message_end", message: { role: "assistant", stopReason: "error", errorMessage, usage: {} } });

describe("rateLimitError", () => {
  test.each([
    ["a 429 error", assistantError(RATE_LIMIT_MESSAGE), RATE_LIMIT_MESSAGE],
    ["a rate_limit_error", assistantError("rate_limit_error: slow down"), "rate_limit_error: slow down"],
    ["another error", assistantError("500 internal"), null],
    ["a 429 followed by a successful turn", [assistantError(RATE_LIMIT_MESSAGE), assistantEnd({})].join("\n"), null],
    ["no message_end", line({ type: "session", id: "s1" }), null],
  ] as const)("%s", (_, stdout, expected) => {
    expect(rateLimitError(stdout)).toBe(expected);
  });
});

describe("runReview", () => {
  const reviewsDir = mkdtempSync(join(tmpdir(), "factory-reviews-test-"));
  // The worktree under review: the reviewer's run compares it before and after.
  const root = join(reviewsDir, "repo");
  execFileSync("git", ["init", "--quiet", root]);
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "--quiet", "--allow-empty", "-m", "init"], { cwd: root });
  afterAll(() => rmSync(reviewsDir, { recursive: true, force: true }));
  const task: Task = {
    title: "Fix the cart",
    request: "The total is off by one.",
    settings: { branch: "main", merge: "auto", maxRounds: 3, review: true },
    agents: { coder: { tier: "big", model: "test/coder", thinking: null }, reviewer: { tier: "huge", model: "test/reviewer", thinking: null } },
    branch: "task",
    mainBranch: "main",
    baseSha: "abc",
  };
  const blocker: Finding = { file: "src/cart.js", line: 5, severity: "blocker", text: "off by one" };
  const child = (overrides: Partial<CommandResult> = {}): CommandResult => ({
    exitCode: 0,
    killed: false,
    timedOut: false,
    durationMs: 42,
    stdout: [line({ type: "session", id: "abc-123" }), verdictEnd([blocker])].join("\n"),
    stdoutTruncated: false,
    output: "",
    ...overrides,
  });
  const review = (result: CommandResult | CommandResult[], calls: { argv: string[]; options: CommandOptions }[] = [], patch = "diff --git a/src/cart.js b/src/cart.js\n", followUps: string[] = [], cancelled = false) =>
    runReview({
      exec: async (argv, options) => {
        calls.push({ argv, options });
        if (!Array.isArray(result)) return result;
        return result[Math.min(calls.length, result.length) - 1];
      },
      root,
      round: 2,
      task,
      gates: [],
      followUps,
      diff: { base: "tree", paths: ["src/cart.js"], patch },
      agent: { tier: "small", model: "anthropic/claude-haiku-5-5", thinking: null },
      rolePrompt: "Be strict.",
      reviewsDir,
      cancelled: () => cancelled,
    });

  test("maps the child's verdict", async () => {
    expect(await review(child())).toMatchObject({ round: 2, status: "ok", approved: false, findings: [blocker] });
  });

  test.each([
    ["aborted", { killed: true, exitCode: null }, false],
    // Cancelled: no verdict, even one the child wrote before it was stopped.
    ["aborted", {}, true],
    ["failed", { exitCode: 1 }, false],
    ["malformed", { stdout: line({ type: "session", id: "abc-123" }) }, false],
  ] as const)("a child that ends %s yields no findings and no approval", async (status, result, cancelled) => {
    const calls: { argv: string[]; options: CommandOptions }[] = [];
    expect(await review(child(result), calls, undefined, [], cancelled)).toMatchObject({ status, approved: false, findings: [] });
    // Only a clean run without a verdict call gets the follow-up.
    expect(calls.length).toBe(status === "malformed" ? 2 : 1);
  });

  test("a reviewer without a verdict call gets one follow-up in its session", async () => {
    const calls: { argv: string[]; options: CommandOptions }[] = [];
    const usage = { input: 1, output: 2, cacheRead: 0, cacheWrite: 0, cost: { total: 0.5 } };
    const prose = child({ stdout: [line({ type: "session", id: "abc-123" }), assistantEnd(usage)].join("\n") });
    const verdict = child({ stdout: [line({ type: "session", id: "abc-123" }), assistantEnd(usage), verdictEnd([blocker])].join("\n") });
    const result = await review([prose, verdict], calls);
    expect(result).toMatchObject({ status: "ok", findings: [blocker], usage: { input: 2, output: 4, cost: 1 } });
    expect(calls.length).toBe(2);
    const flag = (argv: string[], name: string) => argv[argv.indexOf(name) + 1];
    expect(flag(calls[1].argv, "--session-id")).toBe("abc-123");
    expect(flag(calls[1].argv, "--session-dir")).toBe(flag(calls[0].argv, "--session-dir"));
  });

  test("an empty patch is no_diff and starts no child", async () => {
    const calls: { argv: string[]; options: CommandOptions }[] = [];
    expect(await review(child(), calls, "\n")).toMatchObject({ status: "no_diff", approved: false, findings: [], sessionFile: null });
    expect(calls).toEqual([]);
  });

  describe("a rate-limited run", () => {
    const waitBefore = process.env.FACTORY_RATE_LIMIT_WAIT_MS;
    beforeAll(() => {
      process.env.FACTORY_RATE_LIMIT_WAIT_MS = "1";
    });
    afterAll(() => {
      if (waitBefore === undefined) delete process.env.FACTORY_RATE_LIMIT_WAIT_MS;
      else process.env.FACTORY_RATE_LIMIT_WAIT_MS = waitBefore;
    });
    const rateLimited = (exitCode: number) => child({ exitCode, stdout: [line({ type: "session", id: "abc-123" }), assistantError(RATE_LIMIT_MESSAGE)].join("\n") });

    test.each([0, 1])("with exit code %i runs again with the same argv", async (exitCode) => {
      const calls: { argv: string[]; options: CommandOptions }[] = [];
      expect(await review([rateLimited(exitCode), child()], calls)).toMatchObject({ status: "ok", findings: [blocker] });
      expect(calls.length).toBe(2);
      expect(calls[1].argv).toEqual(calls[0].argv);
    });

    test("that lasts is failed after its retries, with no verdict follow-up", async () => {
      const calls: { argv: string[]; options: CommandOptions }[] = [];
      expect(await review(rateLimited(0), calls)).toMatchObject({ status: "failed", approved: false, findings: [] });
      expect(calls.length).toBe(1 + RATE_LIMIT_RETRIES);
    });
  });

  describe("the system prompt file", () => {
    const SESSION_ID = "S";
    test.each([
      ["a new session rewrites it", undefined, false, "OLD"],
      ["a session id without its session writes it", SESSION_ID, false, null],
      ["a resumed session keeps it", SESSION_ID, true, "KEPT"],
    ] as const)("%s", async (_name, sessionId, hasSessionFile, existing) => {
      const dir = mkdtempSync(join(reviewsDir, "session-"));
      const file = join(dir, "system-prompt.md");
      if (existing !== null) writeFileSync(file, existing);
      if (hasSessionFile) writeFileSync(join(dir, `2026-01-01T00-00-00-000Z_${SESSION_ID}.jsonl`), "");
      const calls: string[][] = [];
      await runRoleChild(
        async (argv) => {
          calls.push(argv);
          return child();
        },
        "reviewer",
        { cwd: join(dir, "cwd"), worktree: root, dir, sessionId, agentRole: "task-reviewer", agent: { tier: "small", model: "test/reviewer", thinking: null }, rolePrompt: "Be strict.", prompt: "go", log: () => {}, cancelled: () => false, takesAgentSlot: false },
      );
      expect(calls[0][calls[0].indexOf("--append-system-prompt") + 1]).toBe(file);
      const text = readFileSync(file, "utf8");
      if (existing === "KEPT") expect(text).toBe("KEPT");
      else expect(text).toContain("Be strict.");
      expect(text).not.toBe("OLD");
    });
  });
});
