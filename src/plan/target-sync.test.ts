/**
 * `syncTarget` over real git repos: what reaches a plan's central branch and its wave branch, and the wave syncs the
 * orchestrator reads. Green target commits are marked by a merged wave's `merge.to`; a red one is proven failing.
 */
import { expect } from "bun:test";
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { git, until } from "../task/core-test-kit.ts";
import { BRANCH, caseDir, commit, declaration, eachWave, holding, setState, useWaveFixture, WAVE } from "../wave/wave-test-kit.ts";
import { appendWaveEvent, appendWaveEvents, createWave, readWaveSyncs, wavePokePath } from "../wave/wave-store.ts";
import { memoryStoreRoot } from "../base/store.ts";
import { appendPlanEvent } from "./plan-state.ts";
import { targetGate } from "./sync-facts.ts";
import { syncTarget } from "./target-sync.ts";

const test = useWaveFixture();

const CENTRAL = "central";
const PLAN_WAVE_BRANCH = "central-w1";

const contains = (repo: string, branch: string, commitId: string): boolean => {
  try {
    git(repo, "merge-base", "--is-ancestor", commitId, branch);
    return true;
  } catch {
    return false;
  }
};

/** A repo whose plan's central branch and the plan's building wave (`tasks` with their declared files) sit on `main`. */
async function plannedWave(config: string, tasks: { key: string; files: string[] }[]): Promise<string> {
  process.env.MEMORY_STORE_ROOT = join(caseDir, "stores");
  const store = `plan-${crypto.randomUUID()}`;
  // The store exists before the wave is declared, so the wave's home lies in it.
  mkdirSync(join(memoryStoreRoot(), store), { recursive: true });
  const repo = join(caseDir, "repo");
  mkdirSync(repo);
  git(repo, "init", "--quiet", "-b", "main");
  commit(repo, "factory.yaml", config, "init");
  const base = commit(repo, "lib.ts", "export const lib = 1;\n", "feat: lib");
  git(repo, "branch", CENTRAL, "main");
  git(repo, "branch", PLAN_WAVE_BRANCH, "main");
  await appendPlanEvent(store, { kind: "declared", repo, planName: store, branch: CENTRAL, worktree: repo, target: "main", brainstormRepo: repo, origin: null });
  await createWave(declaration(WAVE(), { repo, plan: store, branch: PLAN_WAVE_BRANCH, target: CENTRAL, base, origin: null }));
  const specs = tasks.map(({ key, files }) => ({ key, title: `feat: ${key}`, request: `do ${key}`, after: [], id: `id-${key}`, files }));
  await appendWaveEvent(WAVE(), { kind: "tasks", tasks: specs });
  return repo;
}

/** Commits on `main` a change a merged wave produced: the target's gate is green without a proof. */
async function greenCommit(repo: string, file: string, text: string): Promise<string> {
  const commitId = commit(repo, file, text, "feat: the target moves");
  const id = crypto.randomUUID();
  await createWave(declaration(id, { repo, plan: null, tag: `factory/green-${id.slice(0, 8)}`, origin: null }));
  await appendWaveEvents(id, [
    { at: new Date().toISOString(), kind: "merge", from: "base", to: commitId },
    { at: new Date().toISOString(), kind: "stage", stage: "merged", reason: null },
  ]);
  return commitId;
}

const sync = (repo: string) => holding(() => syncTarget(repo, "main", null, process.env));

test("a green target reaches the central and its wave branch, with one WaveSync per new tip naming the affected tasks", async () => {
  const repo = await plannedWave("gates: []\n", [
    { key: "alpha-task", files: ["lib.ts"] },
    { key: "beta-task", files: ["docs/"] },
  ]);

  const unrelated = await greenCommit(repo, "unrelated.txt", "unrelated\n");
  await sync(repo);
  expect([contains(repo, CENTRAL, unrelated), contains(repo, PLAN_WAVE_BRANCH, unrelated)]).toEqual([true, true]);
  const [silent] = await readWaveSyncs(WAVE());
  expect(silent).toMatchObject({ commit: git(repo, "rev-parse", PLAN_WAVE_BRANCH), message: null });
  expect(existsSync(wavePokePath(WAVE()))).toBe(false);

  const libChange = await greenCommit(repo, "lib.ts", "export const lib = 2;\n");
  await sync(repo);
  const syncs = await readWaveSyncs(WAVE());
  expect(syncs).toHaveLength(2);
  expect(syncs[1].commit).toBe(git(repo, "rev-parse", PLAN_WAVE_BRANCH));
  expect(contains(repo, PLAN_WAVE_BRANCH, libChange)).toBe(true);
  expect(syncs[1].message).toContain("alpha-task");
  expect(syncs[1].message).not.toContain("beta-task");
  expect(existsSync(wavePokePath(WAVE()))).toBe(true);

  await sync(repo);
  expect(await readWaveSyncs(WAVE())).toHaveLength(2);
}, 30_000);

test("a task merged into the wave branch yields a WaveSync naming the affected sibling tasks, not the merged one", async () => {
  const repo = await eachWave(["alpha", "beta", "gamma"], "running");
  setState("alpha", "done");
  // The merge of alpha: its work, and a change to the file beta added on its own branch.
  git(repo, "branch", "-f", BRANCH, "task-alpha");
  const work = join(caseDir, "merged");
  git(repo, "worktree", "add", "--quiet", work, BRANCH);
  commit(work, "beta.txt", "merged\n", "feat: the merged task's change");
  git(repo, "worktree", "remove", work);

  await sync(repo);

  const syncs = await readWaveSyncs(WAVE());
  expect(syncs).toHaveLength(1);
  expect(syncs[0].commit).toBe(git(repo, "rev-parse", BRANCH));
  expect(syncs[0].message).toContain("beta");
  expect(syncs[0].message).not.toContain("alpha");
  expect(syncs[0].message).not.toContain("gamma");
}, 30_000);

test("a failing target leaves every branch as it was", async () => {
  const repo = await plannedWave('merge_gates:\n  - [sh, -c, "exit 1"]\n', [{ key: "alpha-task", files: ["lib.ts"] }]);
  const tips = () => [git(repo, "rev-parse", CENTRAL), git(repo, "rev-parse", PLAN_WAVE_BRANCH)];
  const before = tips();
  const red = commit(repo, "lib.ts", "export const lib = 3;\n", "feat: a red change");

  await sync(repo);
  await until(async () => (await targetGate(repo, "main", red, null, process.env)).state === "failing", 60_000);
  await sync(repo);

  expect(tips()).toEqual(before);
  expect(await readWaveSyncs(WAVE())).toEqual([]);
}, 90_000);
