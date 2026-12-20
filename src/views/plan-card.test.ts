/** The plan's landing card (`plan-card.ts`), over the fixture of `core-test-kit.ts`. */
import { expect } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { callAction } from "../core.ts";
import { approvedPlanStore, caseDir, caseTests, makeRepo, useCoreFixture } from "../task/core-test-kit.ts";
import { cardText } from "./cards.ts";
import { planCard } from "./plan-card.ts";
import { decisionsFactText, waveContractName, writePlanContract } from "../wave/contracts.ts";
import { appendPoints } from "../plan/plan-points.ts";
import { appendOwnerNotes, ownerNotesPath } from "../plan/owner-notes.ts";
import { newlyCoveredWaves } from "../plan/plan-landing.ts";
import { appendPlanEvent, readPlanState } from "../plan/plan-state.ts";
import { appendWaveEvent, createWave, listWaves } from "../wave/wave-store.ts";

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

test("a second landing's card counts only the waves it covers first and lists none of their items", async () => {
  const repo = await registeredRepoWithStores();
  const { plan: store } = (await approvedPlanStore(repo)).plan;
  const head = execFileSync("git", ["rev-parse", "HEAD"], { cwd: repo, encoding: "utf8" }).trim();
  const mergedWave = async (tag: string, createdAt: string, items: { deviations: string[]; decisions: string[]; openPoint: string; ownerNote: string }) => {
    const id = crypto.randomUUID();
    await createWave({ id, repo, tag, plan: store, title: "feat: w", request: "r", branch: `main-${tag.replace("/", "-")}`, target: "main", base: "abc", origin: null, createdAt, overrides: {} });
    const closing = { kind: "orchestrated", summary: "s", goal: "g", deviations: items.deviations, follow_ups: [items.ownerNote], owner_notes: [{ section: "open", text: items.ownerNote }] };
    await appendWaveEvent(id, closing as Parameters<typeof appendWaveEvent>[1]);
    await appendWaveEvent(id, { kind: "stage", stage: "merged", reason: null });
    const decisionsFact = { op: "add", path: "decisions", description: "d", text: decisionsFactText(items.decisions.map((decision) => ({ decision, reason: "why" }))) };
    await writePlanContract(store, waveContractName(tag), decisionsFact);
    await appendPoints(store, [{ id: `point-${tag}`, kind: "risk", state: "open", text: items.openPoint, file: null, line: null, waveId: id, wave: tag, task: null, why: null }]);
  };
  const land = async () => {
    const covered = newlyCoveredWaves((await readPlanState(store))!, await listWaves({ plan: store }));
    const ownerNotes = await appendOwnerNotes(store, covered);
    await appendPlanEvent(store, { kind: "landed", target: "main", commit: head });
    return planCard(store, { waves: covered.map((wave) => wave.declaration.id), ownerNotes });
  };

  await mergedWave("plan/w1", "2026-01-01T00:00:00.000Z", { deviations: ["FIRST-DEVIATION"], decisions: ["FIRST-DECISION"], openPoint: "FIRST-POINT", ownerNote: "FIRST-OWNER" });
  await land();
  await mergedWave("plan/w2", "2999-01-01T00:00:00.000Z", { deviations: ["SECOND-DEVIATION-A", "SECOND-DEVIATION-B"], decisions: ["SECOND-A", "SECOND-B", "SECOND-A"], openPoint: "SECOND-POINT", ownerNote: "SECOND-OWNER" });
  const second = await land();

  expect(second.rows).toEqual([
    { label: "deviations", text: "2" },
    { label: "decisions", text: "2" },
    { label: "open points", text: "1" },
    { label: "owner notes", text: `1 new in ${ownerNotesPath(store)}` },
    { label: "details", text: `plans.report ${store}` },
  ]);
  const text = cardText(second);
  for (const absent of ["FIRST-", "SECOND-", "plan/w"]) expect(text).not.toContain(absent);
});

test("planCard refuses a plan that has not landed", async () => {
  const repo = await registeredRepoWithStores();
  const { plan: store } = (await approvedPlanStore(repo)).plan;
  await expect(planCard(store, { waves: [], ownerNotes: 0 })).rejects.toMatchObject({ code: "refused" });
});
