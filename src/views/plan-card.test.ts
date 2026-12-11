/** The plan's landing card (`plan-card.ts`), over the fixture of `core-test-kit.ts`. */
import { expect } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { callAction } from "../core.ts";
import { approvedPlanStore, caseDir, caseTests, fakeRecord, makeRepo, TASK_ENTRY, useCoreFixture, writeSession } from "../task/core-test-kit.ts";
import { cardText } from "./cards.ts";
import { planCard } from "./plan-card.ts";
import { decisionsFactText, waveContractName, writePlanContract } from "../wave/contracts.ts";
import { appendPoints } from "../plan/plan-points.ts";
import { storeFeedback, storePlanRecord } from "../plan/feedback.ts";
import { appendPlanEvent } from "../plan/plan-state.ts";
import { writeTask } from "../task/tasks.ts";
import { appendWaveEvent, createWave } from "../wave/wave-store.ts";

useCoreFixture();

const test = caseTests();

/** A registered repository, its stores in the case's own directory. */
async function registeredRepoWithStores(): Promise<string> {
  mkdirSync(join(caseDir, "stores"));
  Object.assign(process.env, { MEMORY_STORE_ROOT: join(caseDir, "stores") });
  const repo = makeRepo();
  await callAction("repos.add", {}, { cwd: repo });
  return repo;
}

test("planCard builds the cards-plan shape: landing, a specification per specification of the plan with its tasks' commits and squashed landing, minors and non-empty summary sections, naming no wave", async () => {
  const repo = await registeredRepoWithStores();
  const { plan: { plan: store }, specificationIds: [served] } = await approvedPlanStore(repo, [{ title: "feat: quiet landing", requirements: ["REQ"] }]);
  const declare = async (tag: string, createdAt: string) => {
    const id = crypto.randomUUID();
    await createWave({ id, repo, tag, plan: store, specifications: [served!], title: "feat: quiet notices", request: "r", branch: `main-${tag.replace("/", "-")}`, target: "main", base: "abc", origin: null, createdAt, overrides: {} });
    return id;
  };
  const merged = await declare("plan/merged", "2026-01-01T00:00:00.000Z");
  const cancelled = await declare("plan/cancelled", "2026-01-01T00:00:01.000Z");
  const head = () => execFileSync("git", ["rev-parse", "HEAD"], { cwd: repo, encoding: "utf8" }).trim();
  const mergedFrom = head();
  mkdirSync(join(repo, "scripts"));
  writeFileSync(join(repo, "scripts", "migrate-x.ts"), "\n");
  execFileSync("git", ["add", "-A"], { cwd: repo });
  execFileSync("git", ["commit", "--quiet", "-m", "chore: land the plan"], { cwd: repo });
  const landing = head();
  const record = { ...fakeRecord(crypto.randomUUID(), repo), wave: merged, plan: store };
  await writeTask(record);
  const taskCommit = "fedcba9876543210";
  writeSession(record, [TASK_ENTRY, { type: "custom", customType: "factory-merge", timestamp: "2026-01-01T00:00:01.000Z", data: { ok: true, commit: taskCommit, error: null, depsSynced: false } }]);
  const tasks = [
    { key: "notify", title: "feat(notify): one card", request: "r", after: [], id: record.id },
    { key: "later", title: "fix: never started", request: "r", after: [], id: crypto.randomUUID() },
  ];
  await appendWaveEvent(merged, { kind: "tasks", tasks });
  await appendWaveEvent(merged, { kind: "task", key: "notify", taskId: record.id, sessionId: record.sessionId });
  const closing = (value: string) => ({ kind: "orchestrated", summary: "s", goal: "g", deviations: [`DEVIATION-${value}`], owner_changes: [`OWNER-${value}`], breaking: [], follow_ups: [`FOLLOW-${value}`] }) as Parameters<typeof appendWaveEvent>[1];
  await appendWaveEvent(merged, closing("OLD"));
  await appendWaveEvent(merged, closing("NEW"));
  await appendWaveEvent(merged, { kind: "merge", from: mergedFrom, to: landing, ref: "refs/factory/x", commits: 2, subjects: ["feat(notify): one card"] } as Parameters<typeof appendWaveEvent>[1]);
  await appendWaveEvent(merged, { kind: "stage", stage: "merged", reason: null });
  await appendWaveEvent(cancelled, { kind: "stage", stage: "cancelled", reason: null });
  for (const what of ["slow", "slower"]) await storeFeedback(store, { kind: "runtime", what, cost: null, suggestion: null, task: null, wave: merged, role: "coder" });
  const brainstormPlan = (await storePlanRecord(store))!;
  await brainstormPlan.brainstorm.logs.decision.add({ title: "BRAINSTORM-DECISION", text: "why", from: [brainstormPlan.record.id] }, "orchestrator");
  const decisionsFact = (decisions: string[]) => ({ op: "add", path: "decisions", description: "d", text: decisionsFactText(decisions.map((decision) => ({ decision, reason: "why" }))) });
  const restated = Array.from({ length: 12 }, (_, index) => `MERGED-${index + 1}`);
  await writePlanContract(store, waveContractName("plan/merged"), decisionsFact(restated.slice(0, 3)));
  await writePlanContract(store, waveContractName("plan/merged"), decisionsFact(restated));
  await writePlanContract(store, waveContractName("plan/cancelled"), decisionsFact(["MERGED-2", "CANCELLED-A"]));
  const point = (id: string, kind: "risk" | "minor", state: "open" | "closed", file: string | null) => ({ id, kind, state, text: `text-${id}`, file, line: file === null ? null : 7, waveId: merged, wave: "plan/merged", task: null, why: null });
  await appendPoints(store, [point("p1", "risk", "open", "src/a.ts"), point("p2", "minor", "closed", null), point("p3", "minor", "open", null)]);

  await appendPlanEvent(store, { kind: "landed", target: "main", commit: landing });
  const built = await planCard(store);

  expect(built).toMatchObject({ kind: "plan", landing: { sha: landing.slice(0, 8), subject: "chore: land the plan", target: "main" }, minors: { fixed: 1, open: 1 } });
  expect(built.specifications).toEqual([
    {
      id: served,
      title: "feat: quiet landing",
      cost: 0,
      repo: basename(repo),
      tasks: [
        { key: "notify", title: "feat(notify): one card", state: "interrupted", commit: { sha: taskCommit.slice(0, 8), subject: "feat(notify): one card" } },
        { key: "later", title: "fix: never started", state: "pending" },
      ],
      landed: [{ sha: landing.slice(0, 8), subject: "feat: quiet notices" }],
    },
  ]);
  const decisions = built.summary!.find((section) => section.title === "decisions")!.items;
  expect(decisions.slice(0, 10)).toEqual(restated.slice(0, 10));
  expect(decisions).toHaveLength(11);
  expect(decisions[10]).toBe("3 more");
  expect(built.summary).toEqual([
    { title: "deviations", items: ["DEVIATION-NEW"] },
    { title: "owner changes", items: ["OWNER-NEW"] },
    { title: "migrations", items: ["run once at deploy: bun scripts/migrate-x.ts"] },
    { title: "follow-ups", items: ["FOLLOW-NEW"] },
    { title: "decisions", items: decisions },
    { title: "frictions", items: ["feedback: runtime 2"] },
    { title: "open points", items: ["risk: text-p1 (src/a.ts:7)", "minor: text-p3"] },
  ]);
  const text = cardText(built);
  for (const absent of ["plan/merged", "plan/cancelled", merged.slice(0, 8), cancelled.slice(0, 8), record.id.slice(0, 8)]) expect(text).not.toContain(absent);
});

test("planCard puts merged waves serving no specification into one specification and leaves out what a quiet plan has nothing for", async () => {
  const repo = await registeredRepoWithStores();
  const { plan: store } = (await approvedPlanStore(repo)).plan;
  const plain = crypto.randomUUID();
  await createWave({ id: plain, repo, tag: "plan/w2", plan: store, title: "feat: w", request: "r", branch: "main-plan-w2", target: "main", base: "abc", origin: null, createdAt: new Date().toISOString(), overrides: {} });
  const head = execFileSync("git", ["rev-parse", "HEAD"], { cwd: repo, encoding: "utf8" }).trim();
  await appendWaveEvent(plain, { kind: "merge", from: head, to: head, subjects: [] } as Parameters<typeof appendWaveEvent>[1]);
  await expect(planCard(store)).rejects.toMatchObject({ code: "refused" });
  await appendPlanEvent(store, { kind: "landed", target: "main", commit: head });
  const built = await planCard(store);
  expect(built.specifications).toEqual([{ id: "other", title: "waves serving no specification", repo: basename(repo) }]);
  expect([built.minors, built.summary]).toEqual([undefined, undefined]);
});
