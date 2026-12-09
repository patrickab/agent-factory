/**
 * One-time conversion of plan stores, brainstorms and wave logs to the plan approval (no planner, no execution plan,
 * points and feedback as brainstorm records). Idempotent: a second run changes nothing. Prints what it changed.
 * Run once at the deploy (`bun scripts/migrate-plan-approval.ts`) after every pi-host and supervisor session runs the
 * new code; the supervisor then deletes it in a commit (no wave deletes it). The old shapes are read here only.
 */
import { existsSync, readdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { choice, line, Log, number, record, text } from "memory-store";
import { architectDir } from "../src/architect.ts";
import { findBrainstorm, openBrainstorm, type Brainstorm } from "../src/brainstorm.ts";
import { planNameOf } from "../src/feature-plans.ts";
import { readPlanFile } from "../src/plan-file.ts";
import { factoryHome } from "../src/settings.ts";
import { apply, memoryStoreRoot, read } from "../src/store.ts";
import { writeAtomic } from "../src/util.ts";
import { isWaveId, wavePath, wavesDir } from "../src/wave-poke.ts";

type Action = { seq: number; op: string; id: string; data?: Record<string, unknown> };

const root = memoryStoreRoot();
const runFile = (store: string, name: string) => join(root, store, "run", name);

/** Rewrites the action log `file` with `convert` applied to each action; drops its state cache when anything changed. */
async function rewriteActions(file: string, convert: (action: Action) => Action | null): Promise<boolean> {
  if (!existsSync(file)) return false;
  const original = readFileSync(file, "utf8");
  const converted = original
    .split("\n")
    .filter((row) => row.trim())
    .map((row) => convert(JSON.parse(row) as Action))
    .filter((action) => action !== null)
    .map((action) => JSON.stringify(action))
    .join("\n");
  const migrated = converted === "" ? "" : `${converted}\n`;
  if (migrated === original) return false;
  await writeAtomic(file, migrated);
  rmSync(file.replace(/\.jsonl$/, ".state.json"), { force: true });
  return true;
}

function removeLog(file: string): void {
  rmSync(file, { force: true });
  rmSync(file.replace(/\.jsonl$/, ".state.json"), { force: true });
}

const withDefault = (action: Action, field: string, value: string): Action => {
  const lacksField = action.op === "add" && action.data !== undefined && !(field in action.data);
  return lacksField ? { ...action, data: { ...action.data, [field]: value } } : action;
};

// The old shapes, read only here
const oldPointRecord = record("point", {
  describe: "an old plan point",
  fields: { key: line({ required: true }), kind: choice(["minor", "handover", "risk", "contract_change"]), state: choice(["open", "closed", "dropped"]), text: text(), file: line(), line: number(), waveId: line(), wave: line(), task: line(), why: text() },
});
const oldFeedbackRecord = record("feedback", {
  describe: "an old feedback entry",
  fields: { kind: line(), what: text({ required: true }), cost: text(), suggestion: text(), task: line(), wave: line() },
});
const executionPlanRecord = record("execution_plan", { describe: "an old execution plan version", fields: { waves: text({ required: true }) } });
type PlannedEntry = { tag: string; goals: string[]; after?: string[] };

type OldPlan = { store: string; repo: string; brainstorm: string | undefined; text: string };

async function readOldPlan(store: string): Promise<OldPlan> {
  const [planText] = await read(store, ["run/plan.md"]);
  const field = (name: string) => planText?.match(new RegExp(`^${name}: (.+)$`, "m"))?.[1];
  const repo = field("repository");
  if (planText === null || planText === undefined || repo === undefined) throw new Error(`${store}: run/plan.md has no repository line`);
  return { store, repo, brainstorm: field("brainstorm"), text: planText };
}

function planStores(): string[] {
  return [...new Bun.Glob("*/*/run/plan.md").scanSync({ cwd: root })].map((path) => path.split("/").slice(0, 2).join("/")).sort();
}

function waveIds(): string[] {
  return existsSync(wavesDir()) ? readdirSync(wavesDir()).filter(isWaveId) : [];
}

const declarationOf = (id: string): Record<string, unknown> => (JSON.parse(readFileSync(wavePath(id), "utf8").split("\n")[0]!) as Action).data!;

/** The repositories of the brainstorm session marks. */
function markedRepos(): string[] {
  const marksDir = join(factoryHome(), "brainstorm-sessions");
  if (!existsSync(marksDir)) return [];
  return readdirSync(marksDir).map((name) => (JSON.parse(readFileSync(join(marksDir, name), "utf8")) as { repo: string }).repo);
}

/** Every repository path the stores, waves and brainstorm sessions name, by its directory name: a brainstorm store names only that. */
function knownRepos(plans: OldPlan[]): Map<string, string> {
  const repos = [...plans.map((plan) => plan.repo), ...waveIds().map((id) => declarationOf(id).repo as string), ...markedRepos()];
  return new Map(repos.map((repo) => [basename(repo), repo]));
}

function existingBrainstorms(repos: Map<string, string>): Brainstorm[] {
  const brainstorms: Brainstorm[] = [];
  for (const runDirectory of new Bun.Glob("*/brainstorm/run").scanSync({ cwd: root, onlyFiles: false })) {
    const repo = repos.get(runDirectory.split("/")[0]!);
    const brainstorm = repo === undefined ? null : findBrainstorm(repo);
    if (brainstorm === null) console.log(`skipped brainstorm ${runDirectory}: no store or wave names its repository`);
    else brainstorms.push(brainstorm);
  }
  return brainstorms;
}

async function dropPendingVersions(store: string): Promise<void> {
  const pendingIds = new Set<string>();
  const changed = await rewriteActions(runFile(store, "plan-file.jsonl"), (action) => {
    if (action.op === "add" && action.data?.state === "pending") pendingIds.add(action.id);
    if (pendingIds.has(action.id)) return null;
    if (action.data === undefined || !("state" in action.data)) return action;
    const { state: _state, ...data } = action.data;
    return { ...action, data };
  });
  if (changed) console.log(`${store}: plan file without pending versions and states`);
}

/** Adds `brainstorm:` to run/plan.md: the repository whose plan record lists the store, else the store's own with a new plan record. */
async function linkBrainstorm(plan: OldPlan, brainstorms: Brainstorm[]): Promise<void> {
  if (plan.brainstorm !== undefined) return;
  let owner: string | undefined;
  for (const brainstorm of brainstorms) {
    const plans = await brainstorm.logs.plan.state();
    if (plans.some((item) => item.factory_plans.includes(plan.store))) owner = brainstorm.repo;
  }
  if (owner === undefined) {
    const brainstorm = await openBrainstorm(plan.repo);
    await brainstorm.logs.plan.add({ plan_name: planNameOf(plan.store), approved: "yes", architect: "no", factory_plans: [plan.store] }, "factory");
    if (!brainstorms.some((known) => known.repo === brainstorm.repo)) brainstorms.push(brainstorm);
    owner = plan.repo;
    console.log(`${plan.store}: plan record added to the brainstorm of ${owner}`);
  }
  await apply(plan.store, [{ op: "write_doc", path: "run/plan.md", text: `${plan.text.trimEnd()}\nbrainstorm: ${owner}\n` }]);
  plan.brainstorm = owner;
  console.log(`${plan.store}: brainstorm ${owner}`);
}

async function planRecordId(plan: OldPlan): Promise<{ brainstorm: Brainstorm; planId: string }> {
  const brainstorm = findBrainstorm(plan.brainstorm!)!;
  const planName = planNameOf(plan.store);
  const record = (await brainstorm.logs.plan.state()).find((item) => item.plan_name === planName);
  if (record === undefined) throw new Error(`${plan.store}: the brainstorm of ${plan.brainstorm} has no plan record ${planName}`);
  return { brainstorm, planId: record.id };
}

async function movePointsAndFeedback(plan: OldPlan): Promise<void> {
  const pointsFile = runFile(plan.store, "points.jsonl");
  const feedbackFile = runFile(plan.store, "feedback.jsonl");
  if (!existsSync(pointsFile) && !existsSync(feedbackFile)) return;
  const { brainstorm, planId } = await planRecordId(plan);
  if (existsSync(pointsFile)) {
    const points = await new Log(oldPointRecord, pointsFile, {}).state();
    for (const { id: _id, at: _at, seq: _seq, by, ...point } of points) await brainstorm.logs.point.add({ ...point, from: [planId] }, by);
    removeLog(pointsFile);
    console.log(`${plan.store}: ${points.length} points moved to ${brainstorm.store}`);
  }
  if (existsSync(feedbackFile)) {
    const entries = await new Log(oldFeedbackRecord, feedbackFile, {}).state();
    for (const { id: _id, at: _at, seq: _seq, by, ...entry } of entries) await brainstorm.logs.feedback.add({ ...entry, kind: entry.kind as never, from: [planId] }, by);
    removeLog(feedbackFile);
    console.log(`${plan.store}: ${entries.length} feedback entries moved to ${brainstorm.store}`);
  }
}

/** Prints the entries of the last execution plan version that never got a wave, then deletes the file. */
async function dropExecutionPlan(store: string): Promise<void> {
  const file = runFile(store, "execution-plan.jsonl");
  if (!existsSync(file)) return;
  const last = (await new Log(executionPlanRecord, file, {}).state()).at(-1);
  const entries = last === undefined ? [] : (JSON.parse(last.waves) as PlannedEntry[]);
  const declaredTags = new Set(waveIds().map(declarationOf).filter((declaration) => declaration.plan === store).map((declaration) => declaration.tag));
  for (const entry of entries.filter((planned) => !declaredTags.has(planned.tag))) {
    console.log(`${store}: entry without a wave, declare it with waves.start: tag ${entry.tag}, goals ${entry.goals.join(", ")}, after ${(entry.after ?? []).join(", ") || "-"}`);
  }
  removeLog(file);
  console.log(`${store}: execution plan deleted`);
}

/** The repository of each specification id a store's plan file holds as a goal, per brainstorm repository. */
async function goalRepositories(plans: OldPlan[]): Promise<Map<string, Map<string, string>>> {
  const byBrainstorm = new Map<string, Map<string, string>>();
  for (const plan of plans) {
    const goals = (await readPlanFile(plan.store))?.goals ?? [];
    const repositories = byBrainstorm.get(plan.brainstorm!) ?? new Map<string, string>();
    for (const goal of goals) repositories.set(goal.id, plan.repo);
    byBrainstorm.set(plan.brainstorm!, repositories);
  }
  return byBrainstorm;
}

async function fillBrainstormFields(brainstorm: Brainstorm, goalRepos: Map<string, string>): Promise<void> {
  const runDirectory = join(root, brainstorm.store, "run");
  if (await rewriteActions(join(runDirectory, "plan.jsonl"), (action) => withDefault(action, "architect", "no"))) {
    console.log(`${brainstorm.store}: plans got architect: no`);
  }
  const repositoryOf = (id: string) => {
    const repo = goalRepos.get(id);
    return repo === undefined || repo === brainstorm.repo ? "" : repo;
  };
  if (await rewriteActions(join(runDirectory, "specification.jsonl"), (action) => withDefault(action, "repository", repositoryOf(action.id)))) {
    console.log(`${brainstorm.store}: specifications got their repository`);
  }
}

async function moveArchitectRecords(): Promise<void> {
  const plannersRoot = join(factoryHome(), "planners");
  if (!existsSync(plannersRoot)) return;
  for (const encodedStore of readdirSync(plannersRoot)) {
    const oldDir = join(plannersRoot, encodedStore, "architect");
    if (!existsSync(oldDir)) continue;
    const newDir = architectDir(decodeURIComponent(encodedStore));
    await mkdir(dirname(newDir), { recursive: true });
    renameSync(oldDir, newDir);
    console.log(`moved ${oldDir} to ${newDir}`);
  }
  rmSync(plannersRoot, { recursive: true, force: true });
  console.log(`deleted ${plannersRoot}`);
}

async function dropMergeOnly(): Promise<void> {
  for (const id of waveIds()) {
    const changed = await rewriteActions(wavePath(id), (action) => {
      if (action.seq !== 1 || action.data === undefined || !("mergeOnly" in action.data)) return action;
      const { mergeOnly: _mergeOnly, ...declaration } = action.data;
      return { ...action, data: declaration };
    });
    if (changed) console.log(`wave ${id}: mergeOnly dropped`);
  }
}

const plans = await Promise.all(planStores().map(readOldPlan));
const brainstorms = existingBrainstorms(knownRepos(plans));
for (const plan of plans) {
  await dropPendingVersions(plan.store);
  await linkBrainstorm(plan, brainstorms);
  await movePointsAndFeedback(plan);
  await dropExecutionPlan(plan.store);
}
const goalReposByBrainstorm = await goalRepositories(plans);
for (const brainstorm of brainstorms) await fillBrainstormFields(brainstorm, goalReposByBrainstorm.get(brainstorm.repo) ?? new Map());
await moveArchitectRecords();
await dropMergeOnly();
