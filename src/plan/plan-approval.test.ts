/**
 * The approval of a plan as its run facts show it: each plan store it creates records its spec inputs once; a
 * cross-repository dependency's merged commit is the dependent wave's fixed dependency, its plan branch is pushed to
 * its upstream, and both are named in the dependent's goal; a later wave of that store gets the store's dependencies.
 * Uses the wave fixture (`wave-test-kit.ts`) for a home with a faked `pi`.
 */
import { expect } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { readRunFacts, recordRunFact } from "../base/run-facts.ts";
import { loadDefaults } from "../base/settings.ts";
import { callAction } from "../core.ts";
import { git } from "../task/core-test-kit.ts";
import { declareWave } from "../wave/wave-declare.ts";
import { appendWaveEvent, listWaves } from "../wave/wave-store.ts";
import { caseDir, commit, useWaveFixture } from "../wave/wave-test-kit.ts";
import { openBrainstorm } from "./brainstorm.ts";
import { startApprovedPlan } from "./plan-approval.ts";
import { readPlanState } from "./plan-state.ts";
import { specificationMarkdown, WAVE_PLAN_STEPS } from "./plan-store.ts";

const test = useWaveFixture();

const FACTORY_YAML = "gates: []\n";
const HEADED_SOURCE = "/** Says hello. */\nexport const hello = 1;\n";
const BARE_SOURCE = "export const bare = 2;\n";

/** A new repository `name` of the case, its `main` holding factory.yaml `config`, unregistered. */
function initRepo(name: string, config = FACTORY_YAML): string {
  process.env.MEMORY_STORE_ROOT = join(caseDir, "stores");
  const repo = join(caseDir, name);
  mkdirSync(repo);
  git(repo, "init", "--quiet", "-b", "main");
  mkdirSync(join(caseDir, "agent", "factory"), { recursive: true });
  writeFileSync(join(caseDir, "agent", "factory", "models.yaml"), Bun.YAML.stringify(Object.values(loadDefaults().models)));
  return repo;
}

const PUSH_CASES = [
  { planName: "pushes", config: FACTORY_YAML, isPushed: true },
  { planName: "nopush", config: `${FACTORY_YAML}push: false\n`, isPushed: false },
];

for (const { planName, config, isPushed } of PUSH_CASES) test(`a cross-repository dependency, plan ${planName}, is the dependent wave's dependency at its merged commit, pushed unless push: false; the dependent's goal and later waves follow`, async () => {
  const dependencyRepo = initRepo(`${planName}-dependency`);
  commit(dependencyRepo, "factory.yaml", config, "init");
  const remote = join(caseDir, `${planName}-remote.git`);
  git(caseDir, "init", "--quiet", "--bare", "-b", "main", remote);
  git(dependencyRepo, "remote", "add", "origin", remote);
  git(dependencyRepo, "push", "--quiet", "--set-upstream", "origin", "main");
  const dependentRepo = initRepo(`${planName}-dependent`);
  commit(dependentRepo, "factory.yaml", FACTORY_YAML, "init");
  for (const repo of [dependencyRepo, dependentRepo]) await callAction("repos.add", {}, { cwd: repo });
  const brainstorm = await openBrainstorm(dependencyRepo);
  const dependency = await brainstorm.logs.specification.add({ plan_name: planName, title: "feat: a", today: [], requirements: ["REQ a"], constraints: [] }, "user");
  await brainstorm.logs.specification.add({ plan_name: planName, title: "feat: b", today: [], requirements: ["REQ b"], constraints: [], from: [dependency.id], repo: dependentRepo }, "user");
  await brainstorm.logs.plan.add({ plan_name: planName, approved: "yes" }, "user");
  await startApprovedPlan(dependencyRepo, planName, {});
  const plan = (await readPlanState(`${basename(dependencyRepo)}/${planName}`))!;
  const mergedCommit = commit(plan.worktree, "a.txt", "a\n", "feat: a");
  const [dependencyWave] = await listWaves({ repo: dependencyRepo });
  await appendWaveEvent(dependencyWave.declaration.id, { kind: "merge", from: "f".repeat(40), to: mergedCommit });
  await appendWaveEvent(dependencyWave.declaration.id, { kind: "stage", stage: "merged", reason: null });

  await startApprovedPlan(dependencyRepo, planName, {});
  expect((await startApprovedPlan(dependencyRepo, planName, {})).updated).toEqual([]);

  const remoteBranch = git(remote, "for-each-ref", "--format=%(objectname)", `refs/heads/${plan.branch}`);
  expect(remoteBranch).toBe(isPushed ? mergedCommit : "");
  const [dependentWave] = await listWaves({ repo: dependentRepo });
  expect(dependentWave.fold.goal).toContain(isPushed ? `origin/${plan.branch} at ${mergedCommit}` : "push: false");
  expect(dependentWave.fold.goal).toContain(`.deps/${basename(dependencyRepo)}`);
  const expectedDependencies = [{ repo: dependencyRepo, commit: mergedCommit }];
  expect(dependentWave.declaration.dependencies).toEqual(expectedDependencies);

  const dependentStore = `${basename(dependentRepo)}/${planName}`;
  const fix = await declareWave({ repo: dependentRepo, tag: "fix", title: "fix: b", plan: dependentStore, goal: "Fix b." }, { cwd: undefined, env: undefined, origin: undefined }, WAVE_PLAN_STEPS);
  const [fixWave] = await listWaves({ ids: [fix.wave.id] });
  expect(fixWave.declaration.dependencies).toEqual(expectedDependencies);
}, 30_000);

test("approving a plan records one spec_inputs fact per plan store, with its specifications and the repository's size and map", async () => {
  const repo = initRepo("inputs");
  writeFileSync(join(repo, "binary.dat"), Buffer.from([1, 0, 2]));
  writeFileSync(join(repo, "headed.ts"), HEADED_SOURCE);
  writeFileSync(join(repo, "bare.ts"), BARE_SOURCE);
  commit(repo, "factory.yaml", FACTORY_YAML, "init");
  await callAction("repos.add", {}, { cwd: repo });
  const brainstorm = await openBrainstorm(repo);
  const estimated = await brainstorm.logs.specification.add({ plan_name: "p", title: "feat: a", today: [], requirements: ["REQ a1", "REQ a2"], constraints: [], estimate: "two days" }, "user");
  const unestimated = await brainstorm.logs.specification.add({ plan_name: "p", title: "feat: b", today: ["today"], requirements: ["REQ b"], constraints: [] }, "user");
  await brainstorm.logs.plan.add({ plan_name: "p", approved: "yes" }, "user");

  await startApprovedPlan(repo, "p", {});
  await startApprovedPlan(repo, "p", {});

  const store = `${basename(repo)}/p`;
  const [wave] = await listWaves({ repo });
  // The wave's own fact names its plan, which a wave-scoped read follows to the plan's spec inputs.
  await recordRunFact({ fact: "wave", at: new Date().toISOString(), wave: wave.declaration.id, plan: store, repo, base: "main", factoryYaml: null });
  const { specInputs } = await readRunFacts({ wave: wave.declaration.id });
  const textChars = (item: typeof estimated) => specificationMarkdown({ ...item, repo }).length;
  expect(specInputs.map(({ at: _at, ...inputs }) => inputs)).toEqual([
    {
      plan: store,
      repo: {
        sourceFiles: 3,
        sourceChars: FACTORY_YAML.length + HEADED_SOURCE.length + BARE_SOURCE.length,
        // repo-map's module tree holds every tracked file: factory.yaml, bare.ts and binary.dat have no note
        map: { unexplored: 3, stale: 0, check: 0, current: 1 },
      },
      specifications: [
        { id: estimated.id, requirements: 2, textChars: textChars(estimated), estimate: "two days" },
        { id: unestimated.id, requirements: 1, textChars: textChars(unestimated), estimate: null },
      ],
    },
  ]);
}, 30_000);
