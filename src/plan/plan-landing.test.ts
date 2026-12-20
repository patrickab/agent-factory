import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { approvedPlanStore, expectError, git, registeredRepo, until, useCoreFixture } from "../task/core-test-kit.ts";
import type { PlanState, WaveStage } from "../answers.ts";
import { callAction } from "../core.ts";
import { PLAN_FIX_WAVES } from "./plan-landing.ts";
import { planNameOf } from "../wave/wave-store.ts";
import { proofsDir, proofView } from "../wave/gates-prove.ts";
import { readPlanState } from "./plan-state.ts";
import { liveWaveRunners, appendWaveEvent, createWave, listWaves, readWave } from "../wave/wave-store.ts";

useCoreFixture();

describe("plans.finish on a landing stop", () => {
  const commit = (cwd: string, file: string, text: string) => {
    writeFileSync(join(cwd, file), text);
    git(cwd, "add", file);
    git(cwd, "commit", "-qm", `feat: ${file}`);
    return git(cwd, "rev-parse", "HEAD");
  };
  /** A wave of `plan` tagged `<plan name>/<name>` that rests in `stage`. */
  const endedWave = async (plan: PlanState, name: string, stage: WaveStage) => {
    const id = crypto.randomUUID();
    const base = git(plan.repo, "rev-parse", plan.branch);
    const tag = `${planNameOf(plan.plan)}/${name}`;
    await createWave({ id, repo: plan.repo, tag, plan: plan.plan, title: "feat: w", request: "r", branch: `${plan.branch}-${name}`, target: plan.branch, base, origin: null, createdAt: new Date().toISOString(), overrides: {} });
    await appendWaveEvent(id, { kind: "stage", stage, reason: null });
    return id;
  };
  const finish = (plan: PlanState) => callAction("plans.finish", { plan: plan.plan }, { cwd: plan.repo }) as Promise<{ commit: string; proof?: string; checkoutCollides?: string[]; fixWave?: { id: string; tag: string } }>;
  const fixWavesOf = async (plan: PlanState) => (await listWaves({ repo: plan.repo })).filter((wave) => wave.declaration.tag.startsWith(`${planNameOf(plan.plan)}/fix-`) && wave.fold.stage !== "cancelled");
  const headOf = (plan: PlanState, ref: string) => git(plan.repo, "rev-parse", ref);

  /** A plan with one merged wave whose central branch and target both changed `a.txt`. */
  async function conflictingPlan(): Promise<PlanState> {
    const { plan } = await approvedPlanStore(await registeredRepo());
    commit(plan.worktree, "a.txt", "planned\n");
    await endedWave(plan, "w1", "merged");
    commit(plan.repo, "a.txt", "landed\n");
    return plan;
  }

  /** Answers the fix wave without an error and the plan's landing failure names it. */
  async function expectFixWave(plan: PlanState, answer: { fixWave?: { tag: string } }): Promise<void> {
    const [fixWave] = await fixWavesOf(plan);
    expect(answer.fixWave?.tag).toBe(`${planNameOf(plan.plan)}/fix-1`);
    expect(fixWave.declaration.tag).toBe(answer.fixWave!.tag);
    expect(fixWave.fold.tasks.map((task) => task.key)).toEqual(["fix"]);
    expect((await readPlanState(plan.plan))!.landingFailure?.reason).toContain(answer.fixWave!.tag);
  }

  test("a conflicting target declares the fix wave on the target merged into central with its markers", async () => {
    const plan = await conflictingPlan();
    const [centralBefore, targetTip] = [headOf(plan, plan.branch), headOf(plan, plan.target)];
    const answer = await finish(plan);
    await expectFixWave(plan, answer);
    const markers = headOf(plan, plan.branch);
    expect(answer.commit).toBe(markers);
    expect(git(plan.repo, "rev-list", "--parents", "-n", "1", markers)).toBe(`${markers} ${centralBefore} ${targetTip}`);
    expect(git(plan.repo, "show", `${markers}:a.txt`)).toContain("<<<<<<<");
  });

  test("conflicting uncommitted changes of the plan's worktree are kept under their ref and merged onto the synced tip", async () => {
    const { plan } = await approvedPlanStore(await registeredRepo());
    commit(plan.worktree, "planned.txt", "planned\n");
    await endedWave(plan, "w1", "merged");
    writeFileSync(join(plan.worktree, "a.txt"), "uncommitted\n");
    const targetTip = commit(plan.repo, "a.txt", "landed\n");
    const answer = await finish(plan);
    await expectFixWave(plan, answer);
    const kept = headOf(plan, `refs/factory/plans/${planNameOf(plan.plan)}/worktree-1`);
    expect(git(plan.repo, "show", `${kept}:a.txt`)).toBe("uncommitted");
    expect(git(plan.worktree, "status", "--porcelain")).toBe("");
    const markers = headOf(plan, plan.branch);
    const synced = headOf(plan, `${markers}^`);
    expect(git(plan.repo, "rev-list", "--parents", "-n", "1", markers)).toBe(`${markers} ${synced}`);
    expect(headOf(plan, `${synced}^2`)).toBe(targetTip);
    expect(git(plan.repo, "show", `${markers}:a.txt`)).toContain("<<<<<<<");
  });

  test("a tip whose proof failed declares the fix wave once the proof's runner pokes the plan, central unmoved", async () => {
    const repo = await registeredRepo();
    writeFileSync(join(repo, "factory.yaml"), 'merge_gates:\n  - ["false"]\n');
    git(repo, "commit", "-qam", "feat: red gate");
    const { plan } = await approvedPlanStore(repo);
    commit(plan.worktree, "planned.txt", "planned\n");
    const mergedWave = await endedWave(plan, "w1", "merged");
    const tip = headOf(plan, plan.branch);
    expect(await finish(plan)).toHaveProperty("proof");
    // The failing proof pokes the ended wave, whose runner calls plans.finish again.
    await until(async () => (await readPlanState(plan.plan))!.landingFailure !== null, 60_000);
    const [fixWave] = await fixWavesOf(plan);
    expect((await readPlanState(plan.plan))!.landingFailure?.reason).toContain(`${planNameOf(plan.plan)}/fix-1`);
    expect(fixWave.fold.tasks.map((task) => task.key)).toEqual(["fix"]);
    expect(headOf(plan, plan.branch)).toBe(tip);
    expect((await readWave(mergedWave)).events.filter((event) => event.kind === "note")).toEqual([]);
  });

  test("a landing colliding with uncommitted files of the owner's checkout waits, reports them once and lands once they are gone", async () => {
    const { plan } = await approvedPlanStore(await registeredRepo());
    commit(plan.worktree, "a.txt", "planned\n");
    const mergedWave = await endedWave(plan, "w1", "merged");
    writeFileSync(join(plan.repo, "a.txt"), "the owner's edit\n");
    const targetBefore = headOf(plan, plan.target);
    for (let attempt = 1; attempt <= 2; attempt++) expect((await finish(plan)).checkoutCollides).toEqual(["a.txt"]);
    expect(headOf(plan, plan.target)).toBe(targetBefore);
    expect(readFileSync(join(plan.repo, "a.txt"), "utf8")).toBe("the owner's edit\n");
    expect((await readPlanState(plan.plan))!.landingFailure).toBeNull();
    expect((await readWave(mergedWave)).events.filter((event) => event.kind === "note")).toHaveLength(1);
    git(plan.repo, "checkout", "a.txt");
    await finish(plan);
    expect(git(plan.repo, "show", `${plan.target}:a.txt`)).toBe("planned");
  });

  test("past PLAN_FIX_WAVES a stop fails the landing as before", async () => {
    const plan = await conflictingPlan();
    for (let n = 1; n <= PLAN_FIX_WAVES; n++) await endedWave(plan, `fix-${n}`, "cancelled");
    const centralBefore = headOf(plan, plan.branch);
    await expectError(finish(plan), "failed");
    expect(await fixWavesOf(plan)).toEqual([]);
    expect(headOf(plan, plan.branch)).toBe(centralBefore);
    expect((await readPlanState(plan.plan))!.stage).toBe("landing_failed");
  });
  test("past PLAN_FIX_WAVES a red proof fails the landing once: its failing re-proof starts no further landing", async () => {
    const repo = await registeredRepo();
    writeFileSync(join(repo, "factory.yaml"), 'merge_gates:\n  - ["false"]\n');
    git(repo, "commit", "-qam", "feat: red gate");
    const { plan } = await approvedPlanStore(repo);
    commit(plan.worktree, "planned.txt", "planned\n");
    const mergedWave = await endedWave(plan, "w1", "merged");
    for (let n = 1; n <= PLAN_FIX_WAVES; n++) await endedWave(plan, `fix-${n}`, "cancelled");
    expect(await finish(plan)).toHaveProperty("proof");
    const proofs = async () => Promise.all(readdirSync(proofsDir()).filter((name) => name.endsWith(".jsonl")).map((name) => proofView(name.slice(0, -".jsonl".length))));
    // The first proof's poke lands once (fails, a re-proof starts); the re-proof's poke finds the end handled.
    await until(async () => (await proofs()).length === 2 && (await proofs()).every((proof) => proof.state === "failing") && (await liveWaveRunners(mergedWave)).length === 0, 60_000);
    expect((await readPlanState(plan.plan))!.stage).toBe("landing_failed");
    expect(await fixWavesOf(plan)).toEqual([]);
    expect((await readWave(mergedWave)).events.filter((event) => event.kind === "note")).toHaveLength(1);
  });
});
