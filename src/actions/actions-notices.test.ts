/**
 * `notices.pending` and `notices.claim` on the real core: a due notice is answered once, whichever process asks, and
 * an origin-less plan wave's notice reaches a session of its repository.
 */
import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { callAction } from "../core.ts";
import { caseDir, fakeRecord, TASK_ENTRY, useCoreFixture, writeSession } from "../task/core-test-kit.ts";
import { lockFile } from "../base/lock.ts";
import { recordScoutState, scoutDir, scoutLockPath, writeScoutDeclaration } from "../agents/scouts.ts";
import { writeTask } from "../task/tasks.ts";
import { appendWaveEvent, createWave } from "../wave/wave-store.ts";

useCoreFixture();

const TASK_ID = "a0710000-0000-4000-8000-000000000001";
const WAVE_ID = "a0710000-0000-4000-8000-000000000002";
const SCOUT_ID = "a0710000-0000-4000-8000-000000000003";

/** The keys `notices.pending` answers `origin` of `repo`, through the core in this process. */
async function pendingKeys(origin: string, repo?: string): Promise<string[]> {
  const look = await callAction("notices.pending", { origin, ...(repo === undefined ? {} : { repo }) });
  return look.notices.map((notice) => notice.key);
}

/** The same call in a CLI child, as the plugin makes it. */
async function pendingKeysInChild(origin: string): Promise<string[]> {
  const child = Bun.spawn(["bun", join(import.meta.dirname, "..", "cli.ts"), "notices.pending", "-", "--call"], { stdin: "pipe", stdout: "pipe", env: process.env });
  child.stdin.write(JSON.stringify({ origin }));
  await child.stdin.end();
  const answer = JSON.parse(await new Response(child.stdout).text()) as { result: { notices: { key: string }[] } };
  return answer.result.notices.map((notice) => notice.key);
}

async function blockedTask(origin: string): Promise<void> {
  const record = { ...fakeRecord(TASK_ID, join(caseDir, "repo")), origin };
  await writeTask(record);
  writeSession(record, [TASK_ENTRY, { type: "custom", customType: "factory-state", timestamp: "2026-01-01T00:01:00.000Z", data: { state: "blocked", round: 1, reason: "gates_failed" } }]);
}

describe("notices.pending", () => {
  test("answers a due notice once, to this process or another", async () => {
    await blockedTask("sess-A");
    const first = await pendingKeys("sess-A");
    expect(first.some((key) => key.startsWith(`task:${TASK_ID}`))).toBe(true);
    expect([await pendingKeysInChild("sess-A"), await pendingKeys("sess-A")]).toEqual([[], []]);
  });

  test("answers an origin-less plan wave's notice to one session of its repository, none of another", async () => {
    const repo = join(caseDir, "repo");
    await createWave({ id: WAVE_ID, repo, tag: "p/w1", plan: "app/plan", title: "wave 1", request: "", branch: "wave-1", target: "main", base: "0".repeat(40), contracts: [], origin: null, createdAt: "2026-01-01T00:00:00.000Z", overrides: {} });
    await appendWaveEvent(WAVE_ID, { kind: "stage", stage: "blocked", reason: "gates" });
    const elsewhere = await pendingKeys("sess-C", join(caseDir, "other"));
    const [own, peer] = [await pendingKeys("sess-A", repo), await pendingKeys("sess-B", repo)];
    expect([elsewhere, own.filter((key) => key.startsWith(`wave:${WAVE_ID}`)).length, peer]).toEqual([[], 1, []]);
  });
});

describe("notices.claim", () => {
  test("claims a waited scout's report once; notices.pending answers it no more", async () => {
    const caller = { kind: "session" as const, id: "sess-A" };
    const dir = scoutDir(caller, SCOUT_ID);
    // Held by this process, as by a live runner: the scout is not interrupted.
    await lockFile(scoutLockPath(dir), "held by the test");
    await writeScoutDeclaration(dir, { id: SCOUT_ID, caller, repo: join(caseDir, "repo"), cwd: caseDir, concern: "how a works", questions: [], mapStore: "app", plan: null, writes: [], length: "normal", commit: "abc", agent: { tier: "small", model: "test/scout", thinking: null }, createdAt: "2026-01-01T00:00:00.000Z" });
    await recordScoutState(dir, "done");
    const claims = [await callAction("notices.claim", { origin: "sess-A", scout: SCOUT_ID }), await callAction("notices.claim", { origin: "sess-A", scout: SCOUT_ID })];
    expect([claims.map((claim) => claim.claimed), await pendingKeys("sess-A")]).toEqual([[true, false], []]);
  });
});
