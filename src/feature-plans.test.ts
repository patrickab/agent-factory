import { describe, expect, test } from "bun:test";
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { openBrainstorm } from "./brainstorm.ts";
import { approvedPlanStore, caseDir, expectError, git, makeRepo, registeredRepo, startPlanStore, until, useCoreFixture } from "./core-test-kit.ts";
import type { PlanSpecification, PlanState, WaveStage } from "./answers.ts";
import { callAction } from "./core.ts";
import { PLAN_FIX_WAVES, planNameOf, planSpecifications, specificationMarkdown, syncPlanBranch } from "./feature-plans.ts";
import { proofsDir, proofView } from "./gates-prove.ts";
import { readPlanState } from "./plan-state.ts";
import { liveWaveRunners } from "./wave-poke.ts";
import { appendWaveEvent, createWave, listWaves, readWave } from "./waves.ts";

useCoreFixture();

describe("planSpecifications", () => {
  test("answers the plan record's specifications of the plan's own repository, [] without one, not_found without a plan record", async () => {
    mkdirSync(join(caseDir, "stores"), { recursive: true });
    const repo = makeRepo(true, "planned");
    const otherRepo = makeRepo(true, "other");
    const idea = await (await openBrainstorm(repo)).logs.idea.add({ title: "an idea" }, "user");
    const own = { title: "feat: own", today: ["T"], requirements: ["R"], constraints: ["C"], from: [idea.id] };
    const { plan, specificationIds } = await approvedPlanStore(repo, [own, { title: "feat: named", repo }, { title: "feat: elsewhere", repo: otherRepo }]);
    await (await openBrainstorm(repo)).logs.specification.add({ plan_name: "another-plan", title: "feat: other plan" }, "user");
    const [ownId, namedId] = specificationIds;
    expect(await planSpecifications(plan.plan)).toEqual([
      { id: ownId!, repo, ...own },
      { id: namedId!, title: "feat: named", repo, today: [], requirements: [], constraints: [], from: [] },
    ]);

    const { plan: withoutSpecifications } = await approvedPlanStore(repo);
    expect(await planSpecifications(withoutSpecifications.plan)).toEqual([]);

    const { plan: withoutRecord } = await startPlanStore(repo);
    await expectError(planSpecifications(withoutRecord), "not_found");
  });
});

describe("syncPlanBranch", () => {
  const commit = (cwd: string, file: string, text: string) => {
    writeFileSync(join(cwd, file), text);
    git(cwd, "add", file);
    git(cwd, "commit", "-qm", `feat: ${file}`);
    return git(cwd, "rev-parse", "HEAD");
  };
  const cases: { name: string; central?: [string, string]; target?: [string, string]; moves: "none" | "fast-forward" | "merge"; conflicts: string[] }[] = [
    { name: "up to date", moves: "none", conflicts: [] },
    { name: "no own commits", target: ["landed.txt", "landed\n"], moves: "fast-forward", conflicts: [] },
    { name: "diverged", central: ["planned.txt", "planned\n"], target: ["landed.txt", "landed\n"], moves: "merge", conflicts: [] },
    { name: "conflicting", central: ["a.txt", "planned\n"], target: ["a.txt", "landed\n"], moves: "none", conflicts: ["a.txt"] },
  ];
  test.each(cases)("$name", async ({ name, central, target, moves, conflicts }) => {
    mkdirSync(join(caseDir, "stores"), { recursive: true });
    const repo = makeRepo(true, name.replaceAll(" ", "-"));
    const plan = await startPlanStore(repo);
    const centralBefore = central === undefined ? git(repo, "rev-parse", plan.branch) : commit(plan.worktree, ...central);
    const targetTip = target === undefined ? git(repo, "rev-parse", plan.target) : commit(repo, ...target);

    const synced = await syncPlanBranch(plan);

    const centralAfter = git(repo, "rev-parse", plan.branch);
    const expectedTip = { none: centralBefore, "fast-forward": targetTip, merge: centralAfter }[moves];
    expect(synced).toEqual({ tip: expectedTip, conflicts });
    expect(centralAfter).toBe(expectedTip);
    expect(git(plan.worktree, "rev-parse", "HEAD")).toBe(expectedTip);
    if (moves === "merge") expect(git(repo, "rev-list", "--parents", "-n", "1", centralAfter)).toBe(`${centralAfter} ${centralBefore} ${targetTip}`);
  });
});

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
  const finish = (plan: PlanState) => callAction("plans.finish", { plan: plan.plan }, { cwd: plan.repo }) as Promise<{ commit: string; proof?: string; fixWave?: { id: string; tag: string } }>;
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

test("specificationMarkdown renders a specification as the goal the approval stored for it", () => {
  const specification: PlanSpecification = {
    id: "specification-19",
    title: "chore(store): no tracked .docs and no tests in the real root",
    repo: "/repo",
    today: ["Rendered .docs files are tracked; tests have written stores into ~/.pi/memory_store"],
    requirements: ["Tracked .docs/map and .docs/module-map.md are removed", "Tests never write into the real store root: running without an isolated root fails loudly"],
    constraints: ["Evidence and line refs in ~/git/gigachad-bot/review2-agent-factory.md and review2-memory-store.md"],
    from: ["idea-40"],
  };
  // The goal of the wave declared for specification-19 before the plan file was removed.
  const storedGoal =
    "## specification-19: chore(store): no tracked .docs and no tests in the real root\n\nFrom: specification-19\n\n### Today\n- Rendered .docs files are tracked; tests have written stores into ~/.pi/memory_store\n\n### Requirements\n- Tracked .docs/map and .docs/module-map.md are removed\n- Tests never write into the real store root: running without an isolated root fails loudly\n\n### Constraints\n- Evidence and line refs in ~/git/gigachad-bot/review2-agent-factory.md and review2-memory-store.md\n";
  expect(specificationMarkdown(specification)).toBe(storedGoal);
});
