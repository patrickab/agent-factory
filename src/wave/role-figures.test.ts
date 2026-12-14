/** The role figures of a wave's table (`role-figures.ts`) over a test wave with real git. */
import { expect } from "bun:test";
import type { Finding, Severity } from "../answers.ts";
import { git } from "../task/core-test-kit.ts";
import type { WaveOrchestrator } from "./orchestrator-session.ts";
import { coderFigures, orchestratorFigures, reviewerFigures } from "./role-figures.ts";
import type { NewWaveEvent } from "./wave-record.ts";
import { appendWaveEvents, readWave } from "./wave-store.ts";
import { BRANCH, useWaveFixture, WAVE, waveRepo } from "./wave-test-kit.ts";

const test = useWaveFixture();

const usage = { input: 10, output: 5, cacheRead: 3, cacheWrite: 2, cost: 0 };
const agent = { tier: "small" as const, model: "test/reviewer", thinking: null };
const finding = (file: string, severity: Severity): Finding => ({ file, line: null, severity, text: `fix ${file}` });

function taskReview(key: string, at: string, verdict: "approved" | "rejected", tree: string, findings: Finding[]): NewWaveEvent {
  return { kind: "task_review", at, key, taskId: `id-${key}`, round: 1, sessionId: null, agent, verdict, status: verdict, findings, usage, wallMs: 1, tree, base: tree, change: "c", contracts: null };
}

type Turn = WaveOrchestrator["turns"][number];
const turn = (began: string, calls: Turn["calls"]): Turn => ({ calls, answer: "", usage: null, began, last: began });

test("a merged task's lines changed are its commit's added and removed lines", async () => {
  // The wave's branch: `a.txt` on main, then `b.txt` and `c.txt` of one line each.
  const repo = await waveRepo();
  const rounds = [
    { round: 1, trigger: "start" as const, coder: agent },
    { round: 2, trigger: "review" as const, coder: agent },
  ];
  expect(await coderFigures({ repo, merged: git(repo, "rev-parse", `${BRANCH}^`), rounds })).toEqual({ linesChanged: 1, rounds: [{ round: 2, trigger: "review" }] });
  expect((await coderFigures({ repo, merged: null, rounds })).linesChanged).toBeNull();
});

test("a rejected review's finding led to a change only when the next review's tree changed its file", async () => {
  const repo = await waveRepo();
  const treeWithA = git(repo, "rev-parse", `${BRANCH}~2^{tree}`);
  const treeWithB = git(repo, "rev-parse", `${BRANCH}~1^{tree}`);
  await appendWaveEvents(WAVE(), [
    taskReview("a", "2026-01-01T00:01:00.000Z", "rejected", treeWithA, [finding("b.txt", "major"), finding("c.txt", "blocker"), finding("b.txt", "minor")]),
    taskReview("b", "2026-01-01T00:02:00.000Z", "rejected", treeWithA, [finding("b.txt", "major")]),
    taskReview("a", "2026-01-01T00:03:00.000Z", "approved", treeWithB, []),
  ]);
  const figures = await reviewerFigures(repo, (await readWave(WAVE())).fold);
  expect(figures.changeFindings).toEqual({ total: 3, ledToChange: 1 });
  expect(figures.findings).toEqual({ blocker: 1, major: 2, minor: 1 });
  expect(figures.reviews).toEqual({ approved: 1, rejected: 2, failed: 0 });
  expect(figures.tokensPerReview).toBe(20);
});

test("the orchestrator's cut tasks, their longest chain and its relay turns split by plan-changing calls", async () => {
  await waveRepo();
  await appendWaveEvents(WAVE(), [
    { kind: "orchestrator_launch", at: "2026-01-01T00:01:00.000Z", agent, turn: "orchestrating" },
    { kind: "orchestrator_launch", at: "2026-01-01T00:02:00.000Z", agent, turn: "relaying" },
  ]);
  // Tasks `a` and `b` (after `a`) are the wave's; the refused `ghost` never became one.
  const added = { name: "factory", arguments: { action: "waves.add", tasks: [{ key: "a" }, { key: "b" }, { key: "ghost" }] } };
  const turns = [
    turn("2026-01-01T00:01:01.000Z", [added]),
    turn("2026-01-01T00:02:01.000Z", [{ name: "factory", arguments: { action: "tasks.message" } }]),
    turn("2026-01-01T00:02:02.000Z", [{ name: "contract_write", arguments: {} }]),
    turn("2026-01-01T00:02:03.000Z", [{ name: "map_read", arguments: {} }]),
  ];
  expect(orchestratorFigures(await readWave(WAVE()), turns)).toEqual({ tasksCut: 2, longestChain: 2, relays: { changed: 2, acknowledged: 1 } });
});

const GONE_COMMIT = "47f31d397d32cddeae6981458bb702bcd30c9f37";

test("a commit gone from git makes its figures unknown and leaves the rest", async () => {
  const repo = await waveRepo();
  const rounds = [{ round: 1, trigger: "start" as const, coder: agent }];
  expect(await coderFigures({ repo, merged: GONE_COMMIT, rounds })).toEqual({ linesChanged: null, rounds: [] });

  const treeWithA = git(repo, "rev-parse", `${BRANCH}~2^{tree}`);
  await appendWaveEvents(WAVE(), [
    taskReview("a", "2026-01-01T00:01:00.000Z", "rejected", treeWithA, [finding("b.txt", "major")]),
    taskReview("a", "2026-01-01T00:03:00.000Z", "approved", GONE_COMMIT, []),
  ]);
  const figures = await reviewerFigures(repo, (await readWave(WAVE())).fold);
  expect(figures.changeFindings).toEqual({ total: 1, ledToChange: null });
  expect(figures.findings.major).toBe(1);
  expect(figures.reviews).toEqual({ approved: 1, rejected: 1, failed: 0 });
});
