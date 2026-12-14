/** A final wave's kept table (`wave-table.ts`, `wave-kept.ts`): its rows and role figures, and that it outlives the session files. */
import { expect } from "bun:test";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { orchestratorHome } from "./orchestrator.ts";
import { recordWaveKept } from "./wave-kept.ts";
import { appendWaveEvent, readWave, waveReviewsDir } from "./wave-store.ts";
import { waveTable } from "./wave-table.ts";
import { caseDir, endedScout, seedAgentRecord, seedOrchestratorRecord, sessionCall, sessionPath, useWaveFixture, WAVE, waveRepo, writeJsonl } from "./wave-test-kit.ts";
import { TASK_ENTRY } from "../task/core-test-kit.ts";

const test = useWaveFixture();

test("a final wave keeps its table with one row per agent, and answers it after the session files are gone", async () => {
  const repo = await waveRepo();
  const wave = WAVE();
  const { dir: orchestratorDir, sessionId } = orchestratorHome(wave);
  const prompt = { type: "message", timestamp: "2026-01-01T00:00:01.000Z", message: { role: "user", content: [{ type: "text", text: "orchestrate" }] } };
  writeJsonl(join(orchestratorDir, `0_${sessionId}.jsonl`), [prompt, sessionCall("2026-01-01T00:00:02.000Z", 0.1)]);
  await seedOrchestratorRecord(wave);
  writeJsonl(join(waveReviewsDir(wave), `0_${wave}.jsonl`), [sessionCall("2026-01-01T00:00:03.000Z", 0.2)]);
  await seedAgentRecord(`reviewer:${wave}`, "reviewer", { kind: "wave", id: wave }, { dir: waveReviewsDir(wave), id: wave });
  const scoutSession = await endedScout({ kind: "wave", id: wave }, repo, null, "2026-01-01T00:00:04.000Z", [sessionCall("2026-01-01T00:00:04.000Z", 0.3)]);
  await appendWaveEvent(wave, { kind: "stage", stage: "merged", reason: null });
  await recordWaveKept(wave);

  const kept = (await readWave(wave)).fold.kept!.table;
  const roleFiguresOf = (row: (typeof kept.rows)[number]) => [row.coder, row.orchestrator, row.reviewer, row.scout].flatMap((figures, index) => (figures === undefined ? [] : [["coder", "orchestrator", "reviewer", "scout"][index]]));
  const rows = kept.rows.map((row) => ({ role: row.role, name: row.name, figures: roleFiguresOf(row), hasSession: row.figures !== null }));
  expect(rows.toSorted((a, b) => a.name.localeCompare(b.name))).toEqual([
    { role: "scout", name: "c", figures: ["scout"], hasSession: true },
    { role: "coder", name: "feat: Task a", figures: ["coder"], hasSession: true },
    { role: "coder", name: "feat: Task b", figures: ["coder"], hasSession: true },
    { role: "orchestrator", name: "orchestrator", figures: ["orchestrator"], hasSession: true },
    { role: "reviewer", name: "reviewer", figures: ["reviewer"], hasSession: true },
  ]);
  expect(kept.byRole.coder?.count).toBe(2);

  for (const dir of [join(caseDir, "sessions"), orchestratorDir, waveReviewsDir(wave), join(scoutSession, "..")]) rmSync(dir, { recursive: true, force: true });
  expect(await waveTable(wave)).toEqual(kept);
});

test("a round's gates written together at its end count their summed time as gates, none of it as coding", async () => {
  await waveRepo();
  // After the wave's declaration (now), so the task's time on the chain is not clipped away.
  const startMs = Date.now() + 3_600_000;
  const at = (seconds: number) => new Date(startMs + seconds * 1000).toISOString();
  const gate = (durationMs: number) => ({ type: "custom", customType: "factory-gate", timestamp: at(120), data: { round: 1, phase: "gates", argv: ["true"], exitCode: 0, killed: false, durationMs, outputTail: "" } });
  const done = { type: "custom", customType: "factory-state", timestamp: at(120), data: { state: "done", round: 1, reason: "" } };
  // Gates of 60s then 10s, both entries written at 120s: 50s of coding before them.
  writeJsonl(sessionPath("a"), [{ type: "session", version: 3, id: "a", cwd: caseDir }, { ...TASK_ENTRY, timestamp: at(0) }, gate(60_000), gate(10_000), done]);
  await appendWaveEvent(WAVE(), { at: at(200), kind: "stage", stage: "merged", reason: null });

  const chain = (await waveTable(WAVE())).flow.longestChain!;
  expect(chain.keys).toEqual(["a"]);
  expect(chain.codingMs).toBe(50_000);
  expect(chain.notCodingMs.gates).toBe(70_000);
});

test("a task's time waiting for an answer is not coding, in the wave's flow", async () => {
  await waveRepo();
  const startMs = Date.now() + 3_600_000;
  const at = (seconds: number) => new Date(startMs + seconds * 1000).toISOString();
  const state = (seconds: number, name: string) => ({ type: "custom", customType: "factory-state", timestamp: at(seconds), data: { state: name, round: 1, reason: "" } });
  writeJsonl(sessionPath("a"), [{ type: "session", version: 3, id: "a", cwd: caseDir }, { ...TASK_ENTRY, timestamp: at(0) }, state(30, "waiting_answer"), state(90, "running"), state(100, "done")]);
  await appendWaveEvent(WAVE(), { at: at(200), kind: "stage", stage: "merged", reason: null });

  const chain = (await waveTable(WAVE())).flow.longestChain!;
  expect(chain.codingMs).toBe(40_000);
  expect(chain.notCodingMs.waiting_answer).toBe(60_000);
});
