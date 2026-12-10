import { beforeEach, describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { caseDir, fakeRecord, git, makeRepo, noted, until, useCoreFixture } from "../task/core-test-kit.ts";
import { runCommand } from "../base/run.ts";
import type { PiEvent } from "../pool/pi-slot-host.ts";
import { acquireSlot, lookPiSlots, type PiSlot, type SlotOwner } from "../pool/pi-slots.ts";
import { contextPart, readAgentContexts } from "./context-launcher.ts";
import { parseFindings, rateLimitError, reviewPatch, readReviewerOutput, runReview, runReviewer, runRoleChild, withRoleSlot, type ReviewerLaunch } from "./review.ts";
import { lastSlotDir, sessionFolder } from "../base/session-move.ts";
import type { Finding } from "../answers.ts";
import type { Task } from "../task/state.ts";
import { writeTask } from "../task/tasks.ts";

useCoreFixture();

const verdictEnd = (findings: unknown, isError = false): PiEvent => ({ type: "tool_execution_end", toolName: "submit_verdict", isError, result: { details: { findings } } });
const assistantEnd = (usage: unknown): PiEvent => ({ type: "message_end", message: { role: "assistant", usage } });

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

  test("reads the verdict and the summed usage", () => {
    const events = [
      assistantEnd({ input: 4, output: 100, cacheRead: 10, cacheWrite: 50, cost: { total: 0.001 } }),
      { type: "message_end", message: { role: "user", usage: { input: 999 } } },
      assistantEnd({ input: 6, output: 20, cacheRead: 60, cacheWrite: 0, cost: { total: 0.002 } }),
      verdictEnd([finding]),
    ];
    expect(readReviewerOutput(events)).toEqual({
      findings: [finding],
      usage: { input: 10, output: 120, cacheRead: 70, cacheWrite: 50, cost: 0.003 },
    });
  });

  test("a rejected call is no verdict, the last valid call wins", () => {
    expect(readReviewerOutput([verdictEnd([finding], true)]).findings).toBeNull();
    expect(readReviewerOutput([verdictEnd([finding]), verdictEnd([])]).findings).toEqual([]);
    expect(readReviewerOutput([verdictEnd([]), verdictEnd("nonsense")]).findings).toEqual([]);
    expect(readReviewerOutput([assistantEnd({})]).findings).toBeNull();
  });
});

const RATE_LIMIT_MESSAGE = '429 {"type":"error","error":{"type":"rate_limit_error","message":"This request would exceed the rate limit"}}';
const assistantError = (errorMessage: string): PiEvent => ({ type: "message_end", message: { role: "assistant", stopReason: "error", errorMessage, usage: {} } });

describe("rateLimitError", () => {
  test.each([
    ["a 429 error", [assistantError(RATE_LIMIT_MESSAGE)], RATE_LIMIT_MESSAGE],
    ["a rate_limit_error", [assistantError("rate_limit_error: slow down")], "rate_limit_error: slow down"],
    ["another error", [assistantError("500 internal")], null],
    ["a 429 followed by a successful turn", [assistantError(RATE_LIMIT_MESSAGE), assistantEnd({})], null],
    ["no message_end", [{ type: "agent_start" }], null],
  ] as const)("%s", (_, events, expected) => {
    expect(rateLimitError(events)).toBe(expected);
  });
});

const HOST_TEST_TIMEOUT_MS = 60_000;
const REVIEWER = { tier: "small", model: "test/reviewer", thinking: null } as const;
const FINDING: Finding = { file: "x.txt", line: 1, severity: "major", text: "x is wrong" };

describe("role children in pi-slots, with the host's fake pi", () => {
  let repo: string;
  beforeEach(() => {
    process.env.FACTORY_PI_SLOTS = "4";
    repo = makeRepo(true, "repo");
  });

  const head = () => git(repo, "rev-parse", "HEAD");
  const slotRequest = (owner: SlotOwner = { kind: "wave", id: "w1" }, cancelled = () => false, session?: { dir: string; id: string }) => ({ repo, checkout: { commit: head() }, owner, child: false, session, cancelled });
  const reviewerLaunch = (slot: PiSlot, overrides: Partial<ReviewerLaunch> = {}): ReviewerLaunch => ({
    slot,
    dir: join(caseDir, "reviews"),
    sessionId: "wave-session",
    agentRole: "reviewer",
    handle: "reviewer:w1",
    caller: { kind: "wave", id: "w1" },
    agent: REVIEWER,
    rolePrompt: "Be strict.",
    prompt: "review it",
    base: head(),
    diff: { paths: ["a.txt"], patch: "diff --git a/a.txt b/a.txt\n" },
    changed: ["a.txt"],
    diffName: "round-1",
    log: () => {},
    cancelled: () => false,
    ...overrides,
  });
  const sessionText = (dir: string, id: string) => readFileSync(join(dir, readdirSync(dir).find((name) => name.endsWith(`_${id}.jsonl`)) as string), "utf8");

  test(
    "a session goes on in another slot when its last one is held, under its folder: its file is not rewritten",
    async () => {
      const launch = (slot: PiSlot) => runReviewer(reviewerLaunch(slot, { values: { FAKE_VERDICT_wave: "reject" } }));
      const session = { dir: join(caseDir, "reviews"), id: "wave-session" };
      let slotA = "";
      await withRoleSlot(slotRequest(), async (slot) => {
        slotA = slot.dir;
        return await launch(slot);
      });
      const before = sessionText(session.dir, session.id);
      expect(JSON.parse(before.split("\n")[0]).cwd).toBe(sessionFolder(session));
      const holder = (await acquireSlot({ repo, checkout: { commit: head() }, owner: { kind: "task", id: "other" }, prefer: undefined, stop: () => false }))!;
      expect(holder.slot.dir).toBe(slotA);

      let slotB = "";
      let promptFolder = "";
      const run = await withRoleSlot(slotRequest(undefined, undefined, session), async (slot, folder) => {
        slotB = slot.dir;
        promptFolder = folder;
        return await launch(slot);
      });
      await holder.release();

      expect(slotB).not.toBe(slotA);
      expect(run).toMatchObject({ status: "ok", findings: [FINDING, { severity: "minor" }] });
      expect(promptFolder).toBe(sessionFolder(session));
      expect(await lastSlotDir(session)).toBe(slotB);
      expect(sessionText(session.dir, session.id).startsWith(before)).toBe(true);
    },
    HOST_TEST_TIMEOUT_MS,
  );

  test("releases the lease whether the run throws or settles", async () => {
    const thrower = { kind: "wave" as const, id: "throws" };
    const settler = { kind: "plan" as const, id: "settles" };
    expect(await withRoleSlot(slotRequest(thrower), async () => Promise.reject(new Error("boom"))).catch((error: Error) => error.message)).toBe("boom");
    expect(await withRoleSlot(slotRequest(settler), async () => "done")).toBe("done");
    const owners = (await lookPiSlots()).slots.map((entry) => entry.owner);
    expect(owners).not.toContainEqual(thrower);
    expect(owners).not.toContainEqual(settler);
  });

  test(
    "a cancel aborts a held run: the run ends cancelled, the review aborted",
    async () => {
      process.env.FAKE_PI_GATE = join(caseDir, "never");
      let isCancelled = false;
      const cancelled = () => isCancelled;
      await withRoleSlot(slotRequest(undefined, cancelled), async (slot) => {
        const started = Date.now();
        setTimeout(() => (isCancelled = true), 300);
        const run = await runRoleChild("reviewer", { ...reviewerLaunch(slot), cancelled });
        expect(run?.end.kind).toBe("cancelled");
        expect(Date.now() - started).toBeLessThan(10_000);

        isCancelled = false;
        setTimeout(() => (isCancelled = true), 300);
        expect(await runReviewer(reviewerLaunch(slot, { cancelled }))).toMatchObject({ status: "aborted", findings: [] });
      });
    },
    HOST_TEST_TIMEOUT_MS,
  );

  test(
    "a branch moved during a run is no edit of the role child",
    async () => {
      git(repo, "branch", "B");
      const gate = join(caseDir, "gate");
      process.env.FAKE_PI_GATE = gate;
      const merged = git(repo, "commit-tree", `${head()}^{tree}`, "-p", head(), "-m", "merged");
      const run = await withRoleSlot({ ...slotRequest(), checkout: { commit: git(repo, "rev-parse", "B") } }, async (slot) => {
        const running = runRoleChild("reviewer", reviewerLaunch(slot));
        await until(() => noted("rpc").some((command) => (command as { type: string }).type === "prompt"));
        git(repo, "update-ref", "refs/heads/B", merged);
        writeFileSync(gate, "");
        return await running;
      });
      expect(git(repo, "rev-parse", "B")).toBe(merged);
      expect(run).toMatchObject({ end: { kind: "settled" }, edited: [] });
    },
    HOST_TEST_TIMEOUT_MS,
  );

  test(
    "the put-back of an edited folder leaves a branch merged during the run at the merged commit",
    async () => {
      git(repo, "branch", "B");
      const gate = join(caseDir, "gate");
      process.env.FAKE_PI_GATE = gate;
      const start = head();
      const merged = git(repo, "commit-tree", `${start}^{tree}`, "-p", start, "-m", "merged");
      const run = await withRoleSlot({ ...slotRequest(), checkout: { commit: git(repo, "rev-parse", "B") } }, async (slot) => {
        const running = runRoleChild("reviewer", reviewerLaunch(slot));
        await until(() => noted("rpc").some((command) => (command as { type: string }).type === "prompt"));
        git(repo, "update-ref", "refs/heads/B", merged);
        writeFileSync(join(slot.dir, "edited.txt"), "edit");
        writeFileSync(gate, "");
        return await running;
      });
      expect(run?.edited).toContain("edited.txt");
      expect(git(repo, "rev-parse", "B")).toBe(merged);
    },
    HOST_TEST_TIMEOUT_MS,
  );

  test(
    "runReviewer with the fake pi reviewer (FAKE_VERDICT_wave=unchanged) checks the claim against the changed paths",
    async () => {
      const cases = [
        { changed: ["a.txt", "x.txt"], severity: "minor", checked: true },
        { changed: ["a.txt"], severity: "major", checked: false },
      ];
      for (const { changed, severity, checked } of cases) {
        const run = await withRoleSlot(slotRequest(), (slot) => runReviewer(reviewerLaunch(slot, { changed, values: { FAKE_VERDICT_wave: "unchanged" } })));
        expect(run?.findings).toHaveLength(1);
        expect(run?.findings[0]).toMatchObject({ file: "x.txt", severity, unchanged: true });
        expect(run?.findings[0].text.includes("checked:")).toBe(checked);
      }
    },
    HOST_TEST_TIMEOUT_MS,
  );

  test(
    "a rate-limited run runs again in the same session and slot",
    async () => {
      process.env.FACTORY_RATE_LIMIT_WAIT_MS = "1";
      const run = await withRoleSlot(slotRequest(), (slot) => runReviewer(reviewerLaunch(slot, { values: { FAKE_RATE_LIMIT: "1" } })));
      expect(run).toMatchObject({ status: "ok", sessionId: "wave-session" });
      expect(noted<{ sessionId: string }>("rate_limited").map((call) => call.sessionId)).toEqual(["wave-session"]);
    },
    HOST_TEST_TIMEOUT_MS,
  );

  test(
    "a resumed session keeps its system prompt file",
    async () => {
      const file = join(caseDir, "reviews", "system-prompt.md");
      await withRoleSlot(slotRequest(), (slot) => runReviewer(reviewerLaunch(slot)));
      expect(readFileSync(file, "utf8")).toContain("Be strict.");
      writeFileSync(file, "KEPT");
      await withRoleSlot(slotRequest(), (slot) => runReviewer(reviewerLaunch(slot, { rolePrompt: "Be lenient." })));
      expect(readFileSync(file, "utf8")).toBe("KEPT");
    },
    HOST_TEST_TIMEOUT_MS,
  );

  test(
    "records each run's context: composed parts on a new session, the kept system prompt and the message on a resume",
    async () => {
      const dir = join(caseDir, "reviews");
      const promptParts = [contextPart("instruction", "input", false, "## Do\n\nreview it"), contextPart("gates", "input", false, "all passed")];
      const composedPrompt = promptParts.map((part) => part.text).join("\n\n");
      await withRoleSlot(slotRequest(), (slot) => runRoleChild("reviewer", { ...reviewerLaunch(slot), prompt: composedPrompt, promptParts }));
      await withRoleSlot(slotRequest(), (slot) => runRoleChild("reviewer", { ...reviewerLaunch(slot), prompt: "go on" }));
      const [first, second] = await readAgentContexts({ dir, id: "wave-session" });
      const stable = (parts: typeof promptParts) => parts.filter((part) => part.stable);
      const volatile = (parts: typeof promptParts) => parts.filter((part) => !part.stable);
      expect(stable(first.parts).map((part) => part.text).join("\n\n")).toBe(readFileSync(join(dir, "system-prompt.md"), "utf8"));
      expect(volatile(first.parts)).toEqual(promptParts);
      expect(first.cacheShare).toBe(5 / 106);
      expect(stable(second.parts).map((part) => part.name)).toEqual(["system-prompt.md"]);
      expect(volatile(second.parts).map(({ name, text }) => ({ name, text }))).toEqual([{ name: "message", text: "go on" }]);
    },
    HOST_TEST_TIMEOUT_MS,
  );

  test(
    "a task's own review runs on a commit of its folder's state and leaves the folder as it was",
    async () => {
      const record = fakeRecord("abc10000-0000-4000-8000-000000000001", repo);
      git(repo, "branch", record.branch);
      await writeTask(record);
      const taskLease = await acquireSlot({ repo, checkout: { branch: record.branch }, owner: { kind: "task", id: record.id }, stop: () => false });
      const folder = taskLease!.slot.dir;
      writeFileSync(join(folder, "b.txt"), "uncommitted\n");
      process.env.FAKE_VERDICT_wave = "reject";
      const task: Task = { title: "Fix", request: "r", settings: { branch: "main", merge: "auto", maxRounds: 3, review: true }, agents: { coder: REVIEWER, reviewer: REVIEWER }, branch: record.branch, mainBranch: "main", baseSha: head() };
      const review = await runReview({
        exec: runCommand,
        root: folder,
        round: 1,
        task,
        followUps: [],
        diff: { base: head(), paths: ["b.txt"], patch: "diff --git a/b.txt b/b.txt\n" },
        gates: [],
        agent: REVIEWER,
        rolePrompt: undefined,
        reviewsDir: join(caseDir, "task-reviews"),
        cancelled: () => false,
      });
      expect(review).toMatchObject({ status: "ok", approved: false, findings: [FINDING, { severity: "minor" }] });
      expect(git(folder, "rev-parse", "--abbrev-ref", "HEAD")).toBe(record.branch);
      expect(git(folder, "status", "--porcelain")).toBe("?? b.txt");
      const reviewerSlot = (await lookPiSlots()).slots.find(({ slot }) => slot.dir !== folder);
      expect(existsSync(join(reviewerSlot!.slot.dir, "b.txt"))).toBe(true);
      await taskLease!.release();
    },
    HOST_TEST_TIMEOUT_MS,
  );
});

describe("reviewPatch", () => {
  const fileSection = (path: string, lineCount: number): string =>
    `diff --git a/${path} b/${path}\n${Array.from({ length: lineCount - 1 }, (_, index) => `+line ${index}`).join("\n")}\n`;

  test("names the cut file with its left-out lines and every later file, uncapped", () => {
    const first = fileSection("one.ts", 5);
    const second = fileSection("two.ts", 10);
    const patch = first + second + fileSection("three.ts", 4);
    const paths = ["one.ts", "two.ts", "three.ts"];
    expect(reviewPatch({ paths, patch }, patch.length)).not.toContain("TRUNCATED");

    const cutAfterTwoLinesOfSecond = first.length + second.split("\n").slice(0, 2).join("\n").length + 1;
    const cut = reviewPatch({ paths, patch }, cutAfterTwoLinesOfSecond);
    const marker = cut.slice(cut.indexOf("TRUNCATED"));
    expect(marker).toContain("two.ts (8 of its 10 lines");
    expect(marker).toContain("three.ts (4 lines)");
    expect(marker).not.toContain("one.ts");

    const many = Array.from({ length: 510 }, (_, index) => `f${index}.ts`);
    const manyCut = reviewPatch({ paths: many, patch: many.map((path) => fileSection(path, 2)).join("") }, 10);
    for (const path of many) expect(manyCut.slice(manyCut.indexOf("TRUNCATED"))).toContain(`- ${path} (`);
  });
});
