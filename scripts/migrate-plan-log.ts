/**
 * One-time: gives every plan store with a `run/plan.md` its plan log and fold (`src/plan-state.ts`), then removes `run/plan.md`.
 * Appends `declared`, `landed` (the central branch is merged into the target) and one `minors_declared` per minors wave.
 * A store that already has `run/plan-state.json` is skipped. Run once at the deploy (`bun scripts/migrate-plan-log.ts`), then delete this script.
 * Run `scripts/migrate-wave-state.ts` first: minors waves are found through the waves' `fold.json`. Throws before touching a store
 * when a wave linked from `wavesDir()` has none (a dangling link is skipped). A store that has both `run/plan.md` and a plan log is reported, not touched.
 */
import { existsSync, readdirSync } from "node:fs";
import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { appendPlanEvent, readPlanState } from "../src/plan-state.ts";
import { memoryStoreRoot } from "../src/store.ts";
import { ifMissing } from "../src/util.ts";
import { isWaveId, waveDir, wavesDir } from "../src/wave-poke.ts";
import { listWaves } from "../src/waves.ts";

/** The old `run/plan.md`: `key: value` lines. */
function parseOldPlan(text: string): Record<string, string> {
  return Object.fromEntries([...text.matchAll(/^(\w+): (.+)$/gm)].map((match) => [match[1], match[2]]));
}

async function git(repo: string, args: string[]): Promise<{ ok: boolean; out: string }> {
  const child = Bun.spawn(["git", "-C", repo, ...args], { stdout: "pipe", stderr: "ignore" });
  const [out, code] = await Promise.all([new Response(child.stdout).text(), child.exited]);
  return { ok: code === 0, out: out.trim() };
}

/** The central tip when it is merged into the target; null when not, or when the branch or repository is missing. */
async function landedTip(repo: string, branch: string, target: string): Promise<string | null> {
  const tip = await git(repo, ["rev-parse", "--verify", `refs/heads/${branch}`]);
  if (!tip.ok) return null;
  const merged = await git(repo, ["merge-base", "--is-ancestor", tip.out, `refs/heads/${target}`]);
  return merged.ok ? tip.out : null;
}

async function migrate(store: string, text: string): Promise<string> {
  const old = parseOldPlan(text);
  const { repository, branch, worktree, target, brainstorm, origin } = old;
  if (!repository || !branch || !worktree || !target || !brainstorm) return "skipped: run/plan.md lacks a required line";
  const name = store.slice(store.indexOf("/") + 1);
  const wrote = ["declared"];
  await appendPlanEvent(store, { kind: "declared", repo: repository, name, branch, worktree, target, brainstorm, origin: origin ?? null });
  const commit = await landedTip(repository, branch, target);
  if (commit !== null) {
    await appendPlanEvent(store, { kind: "landed", target, commit });
    wrote.push("landed");
  } else {
    wrote.push("no landed (branch not merged, or branch/repository missing)");
  }
  const minorsWaves = (await listWaves({ plan: store })).filter((wave) => wave.declaration.tag === `${name}/minors`);
  for (const wave of minorsWaves) await appendPlanEvent(store, { kind: "minors_declared", wave: wave.declaration.id });
  if (minorsWaves.length > 0) wrote.push(`${minorsWaves.length} minors_declared`);
  await rm(join(memoryStoreRoot(), store, "run", "plan.md"));
  return `wrote ${wrote.join(", ")}`;
}

const waveIdsWithoutFold = (existsSync(wavesDir()) ? readdirSync(wavesDir()) : []).filter((id) => isWaveId(id) && existsSync(waveDir(id)) && !existsSync(join(waveDir(id), "fold.json")));
if (waveIdsWithoutFold.length > 0) {
  throw new Error(`${waveIdsWithoutFold.length} waves have no fold.json (first: ${waveIdsWithoutFold[0]}): run scripts/migrate-wave-state.ts first`);
}

let total = 0;
const root = memoryStoreRoot();
for (const repoDir of readdirSync(root, { withFileTypes: true }).filter((entry) => entry.isDirectory())) {
  for (const planDir of readdirSync(join(root, repoDir.name), { withFileTypes: true }).filter((entry) => entry.isDirectory())) {
    const store = `${repoDir.name}/${planDir.name}`;
    const text = await ifMissing(readFile(join(root, store, "run", "plan.md"), "utf8"), undefined);
    if (text === undefined) continue;
    if ((await readPlanState(store)) !== null) {
      console.log(`${store}: has both run/plan.md and a plan log (an earlier run failed midway?): repair by hand`);
      continue;
    }
    console.log(`${store}: ${await migrate(store, text)}`);
    total++;
  }
}
console.log(`migrated ${total} plan stores`);
