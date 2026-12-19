/** The brainstorm namespace (`actions-brainstorm.ts`) and plan approval and landing across repositories, over the fixture of `core-test-kit.ts`. */
import { expect } from "bun:test";
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { BRAINSTORM_RECORDS } from "../answers.ts";
import { brainstormSession, brainstormStore, findBrainstorm, openBrainstorm } from "../plan/brainstorm.ts";
import { callAction } from "../core.ts";
import { caseDir, caseTests, expectError, failure, git, makeRepo, useCoreFixture } from "../task/core-test-kit.ts";
import { isPlanLanded } from "../plan/plan-store.ts";
import { startApprovedPlan } from "../plan/plan-approval.ts";
import { readPlanState } from "../plan/plan-state.ts";
import { landFinishedPlan } from "../plan/plan-stage.ts";
import { callFactoryTool } from "./factory-tool.ts";
import { appendWaveEvent, listWaves, readWave, waveSlotDependencies } from "../wave/wave-store.ts";
import { memoryStoreRoot } from "../base/store.ts";
import type { Item } from "memory-store";
import { factoryHome } from "../base/settings.ts";
import { acquireSlot } from "../pool/pi-slots.ts";
import { saveDeadTaskWork } from "../task/merge.ts";

useCoreFixture();
const test = caseTests();

type LogView = { seq: number; items: Item[] };
type BrainstormView = { repo: string; store: string; logs: Record<string, LogView>; graph: { nodes: { id: string; status: string }[] } };

const call = async (repo: string, tool: string, args: Record<string, unknown>) => {
  const [record, op] = tool.split("_");
  const { id, based_on_seq, ...data } = args;
  return ((await callAction("brainstorm.call", { repo, record, op, id, based_on_seq, data }, { origin: "view-session" })) as { item: Item | null }).item;
};

test("brainstorm.call writes as the user and brainstorm.get answers every log in priority order", async () => {
  const repo = makeRepo();
  const brainstorm = await openBrainstorm(repo);
  const question = await call(repo, "question_add", { title: "p", text: "t" });
  const decision = await call(repo, "decision_add", { title: "d", text: "t", from: [question?.id] });
  const low = await call(repo, "idea_add", { title: "low", text: "t", priority: 1 });
  const high = await call(repo, "idea_add", { title: "high", text: "t", priority: 5 });
  expect([question?.id, decision?.id, low?.id, high?.id]).toEqual(["question-1", "decision-1", "idea-1", "idea-2"]);

  const view = (await callAction("brainstorm.get", { repo })) as BrainstormView;
  expect(view.repo).toBe(repo);
  expect(view.store).toBe(`${basename(repo)}/brainstorm`);
  for (const [name, log] of Object.entries(view.logs)) {
    const file = brainstorm.logs[name as keyof typeof brainstorm.logs].file;
    const lines = existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean) : [];
    const lastSeq = lines.length === 0 ? 0 : (JSON.parse(lines.at(-1) as string) as { seq: number }).seq;
    expect(log.seq).toBe(lastSeq);
    expect(log.items.every((item) => item.by === "user")).toBe(true);
  }
  expect(view.graph.nodes.find((node) => node.id === question?.id)?.status).toBe("answered");
  expect(view.logs.idea.items.map((item) => item.title)).toEqual(["high", "low"]);
  const scratch = await call(repo, "idea_add", { title: "scratch", text: "t" });
  expect(await call(repo, "idea_purge", { id: scratch?.id })).toBeNull();
});

test("brainstorm.get without a store is not_found, and brainstorm.call refuses ops the user lacks and stale edits", async () => {
  await expectError(callAction("brainstorm.get", { repo: makeRepo(true, "bare") }), "not_found");

  const repo = makeRepo();
  const brainstorm = await openBrainstorm(repo);
  await brainstorm.logs.idea.add({ title: "i", text: "t" }, "user");
  await brainstorm.logs.idea.edit("idea-1", { title: "j" }, "user", 1);
  const cases = [
    { record: "idea", op: "list", code: "invalid" },
    { record: "idea", op: "remove", id: "idea-1", code: "invalid" },
    { record: "idea", op: "edit", id: "idea-1", data: { title: "k" }, code: "invalid" },
    { record: "nope", op: "add", data: { title: "k" }, code: "invalid" },
    { record: "idea", op: "edit", id: "idea-1", based_on_seq: 1, data: { title: "k" }, code: "refused" },
  ] as const;
  for (const { code, ...params } of cases) {
    const before = readFileSync(brainstorm.logs.idea.file, "utf8");
    expect((await failure(callAction("brainstorm.call", { repo, ...params }, { origin: "view-session" }))).code).toBe(code);
    expect(readFileSync(brainstorm.logs.idea.file, "utf8")).toBe(before);
  }
});

/** A registered repository with its own stores root, as the approval's stores and waves need. */
async function approvalRepo(name: string): Promise<string> {
  process.env.MEMORY_STORE_ROOT = join(caseDir, "stores");
  const repo = makeRepo(true, name);
  await callAction("repos.add", {}, { cwd: repo });
  return repo;
}

const specification = (planName: string, title: string, extra: Record<string, unknown> = {}) => ({ plan_name: planName, title, today: [], requirements: [`REQ ${title}`], constraints: [], ...extra });
const planWaves = async (repo: string, store: string) => (await listWaves({ repo })).filter((wave) => wave.declaration.plan === store).map((wave) => wave.declaration);

test("approving a plan through brainstorm.call creates its store and declares a wave per specification, once", async () => {
  const repo = await approvalRepo("approved");
  const brainstorm = await openBrainstorm(repo);
  const a = await brainstorm.logs.specification.add(specification("p", "feat: a"), "user");
  await brainstorm.logs.specification.add(specification("p", "feat: b", { from: [a.id] }), "user");
  const plan = await brainstorm.logs.plan.add({ plan_name: "p", approved: "no" }, "user");

  await callAction("brainstorm.call", { repo, record: "plan", op: "edit", id: plan.id, based_on_seq: plan.seq, data: { approved: "yes" } }, { origin: "view-session" });
  const store = `${basename(repo)}/p`;
  expect((await readPlanState(store))?.brainstormRepo).toBe(repo);
  expect((await brainstorm.logs.plan.state())[0].factory_plans).toEqual([store]);
  const waves = await planWaves(repo, store);
  const waveOf = (id: string) => waves.find((wave) => wave.specifications?.includes(id))!;
  expect(waves.map((wave) => [wave.tag, wave.specifications])).toEqual([
    ["p/specification-1", ["specification-1"]],
    ["p/specification-2", ["specification-2"]],
  ]);
  expect(waveOf("specification-2").after).toEqual([waveOf("specification-1").id]);

  const edited = (await callAction("brainstorm.call", { repo, record: "specification", op: "edit", id: a.id, based_on_seq: a.seq, data: { priority: 3 } }, { origin: "view-session" })) as { started: { declared: string[] } };
  expect(edited.started.declared).toEqual([]);
  expect(await planWaves(repo, store)).toHaveLength(2);
});

test("an edited specification changes its open wave's goal and title, and an edit is refused once its wave merged", async () => {
  const repo = await approvalRepo("edited");
  const brainstorm = await openBrainstorm(repo);
  const a = await brainstorm.logs.specification.add(specification("p", "feat: a"), "user");
  const b = await brainstorm.logs.specification.add(specification("p", "feat: b", { from: [a.id] }), "user");
  await brainstorm.logs.plan.add({ plan_name: "p", approved: "yes" }, "user");
  await startApprovedPlan(repo, "p", {});
  const waves = await planWaves(repo, `${basename(repo)}/p`);
  const waveOf = (id: string) => waves.find((wave) => wave.specifications?.includes(id))!;
  const waveView = async (id: string) => ((await callAction("waves.get", { id: waveOf(id).id })) as { wave: { goal?: string; title: string; stage: string } }).wave;
  const edit = async (item: Item, data: Record<string, unknown>) =>
    (await callAction("brainstorm.call", { repo, record: "specification", op: "edit", id: item.id, based_on_seq: item.seq, data }, { origin: "view-session" })) as { started: { updated: string[] } };

  for (const [item, title] of [[a, "feat: a2"], [b, "feat: b2"]] as const) {
    const edited = await edit(item, { title, requirements: [`REQ ${title}`] });
    expect(edited.started.updated).toEqual([waveOf(item.id).tag]);
    const view = await waveView(item.id);
    expect(view.title).toBe(title);
    expect(view.goal).toContain(`REQ ${title}`);
  }

  await appendWaveEvent(waveOf(a.id).id, { kind: "stage", stage: "building", reason: null });
  const current = (await brainstorm.logs.specification.state()).find((item) => item.id === a.id)!;
  await edit(current, { requirements: ["REQ restarted"] });
  expect((await waveView(a.id)).stage).toBe("orchestrating");

  await appendWaveEvent(waveOf(a.id).id, { kind: "stage", stage: "merged", reason: null });
  const before = (await brainstorm.logs.specification.state()).find((item) => item.id === a.id)!;
  const goalBefore = (await waveView(a.id)).goal;
  expect((await failure(edit(before, { requirements: ["REQ late"] }))).code).toBe("refused");
  expect((await brainstorm.logs.specification.state()).find((item) => item.id === a.id)).toEqual(before);
  expect((await waveView(a.id)).goal).toBe(goalBefore);
});

test("approval refuses a plan with an unconventional title, an open question or a builds-on cycle, leaving the approval written and nothing started", async () => {
  const cases = [
    { name: "title", title: "do b", isQuestionOpen: false, isCycle: false, reasons: ["conventional"] },
    { name: "question", title: "feat: b", isQuestionOpen: true, isCycle: false, reasons: ["question-1"] },
    { name: "cycle", title: "feat: b", isQuestionOpen: false, isCycle: true, reasons: ["specification-1", "specification-2"] },
  ];
  for (const setup of cases) {
    const repo = await approvalRepo(`refused-${setup.name}`);
    const brainstorm = await openBrainstorm(repo);
    const idea = await brainstorm.logs.idea.add({ title: "i", text: "t" }, "user");
    if (setup.isQuestionOpen) await brainstorm.logs.question.add({ title: "open", text: "t", from: [idea.id] }, "user");
    const first = await brainstorm.logs.specification.add(specification("p", setup.title, { from: [idea.id] }), "user");
    if (setup.isCycle) {
      const second = await brainstorm.logs.specification.add(specification("p", "feat: c", { from: [first.id] }), "user");
      await brainstorm.logs.specification.edit(first.id, { from: [idea.id, second.id] }, "user", first.seq);
    }
    const plan = await brainstorm.logs.plan.add({ plan_name: "p", approved: "no" }, "user");

    const refusal = await failure(callAction("brainstorm.call", { repo, record: "plan", op: "edit", id: plan.id, based_on_seq: plan.seq, data: { approved: "yes" } }, { origin: "view-session" }));
    expect(["refused", "invalid"]).toContain(refusal.code);
    for (const reason of setup.reasons) expect(refusal.message).toContain(reason);
    expect((await brainstorm.logs.plan.state())[0].approved).toBe("yes");
    expect(existsSync(join(memoryStoreRoot(), `${basename(repo)}/p`))).toBe(false);
    expect(await listWaves({ repo })).toEqual([]);
    if (!setup.isQuestionOpen) continue;

    await brainstorm.logs.decision.add({ title: "d", text: "t", from: ["question-1"] }, "user");
    const approved = (await brainstorm.logs.plan.state())[0];
    await callAction("brainstorm.call", { repo, record: "plan", op: "edit", id: approved.id, based_on_seq: approved.seq, data: { approved: "yes" } }, { origin: "view-session" });
    expect(await listWaves({ repo })).toHaveLength(1);
  }
});

test("a chain across two repositories (A: s1 and s3 on s2, B: s2 on s1) runs every specification and lands the plan once it is whole, A first", async () => {
  const first = await approvalRepo("first");
  const second = await approvalRepo("second");
  const brainstorm = await openBrainstorm(first);
  const s1 = await brainstorm.logs.specification.add(specification("p", "feat: s1"), "user");
  const s2 = await brainstorm.logs.specification.add(specification("p", "feat: s2", { from: [s1.id], repo: second }), "user");
  await brainstorm.logs.specification.add(specification("p", "feat: s3", { from: [s2.id] }), "user");
  await brainstorm.logs.plan.add({ plan_name: "p", approved: "yes" }, "user");
  const [firstStore, secondStore] = [`${basename(first)}/p`, `${basename(second)}/p`];
  const tagsOf = async (repo: string, store: string) => (await planWaves(repo, store)).map((wave) => wave.tag);
  /** Commits `<name>.txt` in the store's plan worktree, marks the specification's wave merged and runs the plan stage. */
  const mergeWave = async (repo: string, store: string, name: string) => {
    const { worktree } = (await readPlanState(store))!;
    writeFileSync(join(worktree, `${name}.txt`), `${name}\n`);
    git(worktree, "add", `${name}.txt`);
    git(worktree, "commit", "-qm", `feat: ${name}`);
    const wave = (await planWaves(repo, store)).find((declaration) => declaration.tag === `p/specification-${name.slice(1)}`)!;
    await appendWaveEvent(wave.id, { kind: "merge", from: "f".repeat(40), to: git(worktree, "rev-parse", "HEAD") });
    await appendWaveEvent(wave.id, { kind: "stage", stage: "merged", reason: null });
    await landFinishedPlan((await readWave(wave.id)).fold, callFactoryTool);
  };

  expect(await startApprovedPlan(first, "p", {})).toEqual({ declared: ["p/specification-1"], updated: [], waiting: ["specification-2", "specification-3"] });
  expect(await tagsOf(second, secondStore)).toEqual([]);

  await mergeWave(first, firstStore, "s1");
  expect(await isPlanLanded(firstStore)).toBe(false);
  expect(await tagsOf(second, secondStore)).toEqual(["p/specification-2"]);
  expect(await tagsOf(first, firstStore)).toEqual(["p/specification-1"]);

  await mergeWave(second, secondStore, "s2");
  expect(await isPlanLanded(secondStore)).toBe(false);
  expect(await isPlanLanded(firstStore)).toBe(false);
  expect((await tagsOf(first, firstStore)).toSorted()).toEqual(["p/specification-1", "p/specification-3"]);

  await mergeWave(first, firstStore, "s3");
  expect([await isPlanLanded(firstStore), await isPlanLanded(secondStore)]).toEqual([true, true]);
  const landedOf = async (store: string) => (await readPlanState(store))!.landed!;
  const [firstLanded, secondLanded] = [await landedOf(firstStore), await landedOf(secondStore)];
  expect(firstLanded.at < secondLanded.at).toBe(true);
  const [lastWave] = await planWaves(first, firstStore);
  await landFinishedPlan((await readWave(lastWave.id)).fold, callFactoryTool);
  expect([await landedOf(firstStore), await landedOf(secondStore)]).toEqual([firstLanded, secondLanded]);
  const { target } = firstLanded;
  for (const name of ["s1", "s3"]) expect(git(first, "show", `${target}:${name}.txt`)).toBe(name);
});

/** A plan `planName` of two repositories: specification-1 in the first, specification-2 in the second building on it; approved and started. */
async function crossRepoPlan(planName: string) {
  const first = await approvalRepo(`${planName}-first`);
  const second = await approvalRepo(`${planName}-second`);
  const brainstorm = await openBrainstorm(first);
  const a = await brainstorm.logs.specification.add(specification(planName, "feat: a"), "user");
  await brainstorm.logs.specification.add(specification(planName, "feat: b", { from: [a.id], repo: second }), "user");
  await brainstorm.logs.plan.add({ plan_name: planName, approved: "yes" }, "user");
  await startApprovedPlan(first, planName, {});
  const firstStore = `${basename(first)}/${planName}`;
  const [waveA] = await planWaves(first, firstStore);
  return { first, second, firstStore, secondStore: `${basename(second)}/${planName}`, waveA };
}

test("a cross-repository dependent's wave goal names the dependency's .deps path, repository and merged commit", async () => {
  const { first, second, secondStore, waveA } = await crossRepoPlan("located");
  const mergedCommit = "0123456789abcdef0123456789abcdef01234567";
  await appendWaveEvent(waveA.id, { kind: "merge", from: "f".repeat(40), to: mergedCommit });
  await appendWaveEvent(waveA.id, { kind: "stage", stage: "merged", reason: null });

  expect((await startApprovedPlan(first, "located", {})).declared).toEqual(["located/specification-2"]);
  const [waveB] = await planWaves(second, secondStore);
  const goal = ((await callAction("waves.get", { id: waveB.id })) as { wave: { goal: string } }).wave.goal;
  for (const location of [`.deps/${basename(first)}`, mergedCommit, first]) expect(goal).toContain(location);
  expect((await startApprovedPlan(first, "located", {})).updated).toEqual([]);
});

/** Commits `<name>.txt` on the store's plan branch through its worktree; answers the tips before and after, as a wave's merge records them. */
async function commitOnPlanBranch(store: string, name: string): Promise<{ from: string; to: string }> {
  const { worktree } = (await readPlanState(store))!;
  const from = git(worktree, "rev-parse", "HEAD");
  writeFileSync(join(worktree, `${name}.txt`), `${name}\n`);
  git(worktree, "add", `${name}.txt`);
  git(worktree, "commit", "-qm", `feat: ${name}`);
  return { from, to: git(worktree, "rev-parse", "HEAD") };
}

/** Marks the wave merged at `merge` and runs its plan stage. */
async function mergeAndLand(waveId: string, merge: { from: string; to: string }): Promise<void> {
  await appendWaveEvent(waveId, { kind: "merge", ...merge });
  await appendWaveEvent(waveId, { kind: "stage", stage: "merged", reason: null });
  await landFinishedPlan((await readWave(waveId)).fold, callFactoryTool);
}

test("a dependent wave's slots see the built-on repository's merged commit read-only at .deps, unmoved by later merges, and the plan lands on both targets", async () => {
  const { first, second, firstStore, secondStore, waveA } = await crossRepoPlan("linked");
  const merged = await commitOnPlanBranch(firstStore, "built-on");
  await mergeAndLand(waveA.id, merged);
  const [waveB] = await planWaves(second, secondStore);
  expect(waveB.dependencies).toEqual([{ repo: first, commit: merged.to }]);
  /** Leases a slot as wave B's agents do and reads its link to the first repository. */
  const dependencyInSlot = async () => {
    const wave = (await readWave(waveB.id)).declaration;
    const lease = (await acquireSlot({ repo: second, checkout: { commit: wave.base }, dependencies: waveSlotDependencies(wave), owner: { kind: "wave", id: wave.id }, stop: () => false, saveDeadHolderWork: saveDeadTaskWork }))!;
    try {
      const link = join(lease.slot.dir, ".deps", basename(first));
      const isWritable = (path: string) => (statSync(path).mode & 0o222) !== 0;
      return { commit: git(link, "rev-parse", "HEAD"), files: readdirSync(link).toSorted(), isWritable: isWritable(link) || isWritable(join(link, "built-on.txt")) };
    } finally {
      await lease.release();
    }
  };

  const seen = await dependencyInSlot();
  expect(seen).toEqual({ commit: merged.to, files: expect.arrayContaining(["built-on.txt"]), isWritable: false });
  await commitOnPlanBranch(firstStore, "later");
  await startApprovedPlan(first, "linked", {});
  const seenAfterLaterMerge = await dependencyInSlot();
  expect(seenAfterLaterMerge).toEqual(seen);
  expect(seenAfterLaterMerge.files).not.toContain("later.txt");

  await mergeAndLand(waveB.id, await commitOnPlanBranch(secondStore, "dependent"));
  expect([await isPlanLanded(firstStore), await isPlanLanded(secondStore)]).toEqual([true, true]);
  const [firstTarget, secondTarget] = [(await readPlanState(firstStore))!.landed!.target, (await readPlanState(secondStore))!.landed!.target];
  expect(git(first, "merge-base", merged.to, firstTarget)).toBe(merged.to);
  expect(git(second, "show", `${secondTarget}:dependent.txt`)).toBe("dependent");
});

test("a two-repository plan whose built-on repository fails to land moves neither target", async () => {
  const { first, second, firstStore, secondStore, waveA } = await crossRepoPlan("unlanded");
  await mergeAndLand(waveA.id, await commitOnPlanBranch(firstStore, "built-on"));
  const [waveB] = await planWaves(second, secondStore);
  const targets = async () => [git(first, "rev-parse", (await readPlanState(firstStore))!.target), git(second, "rev-parse", (await readPlanState(secondStore))!.target)];
  const targetsBefore = await targets();

  writeFileSync(join((await readPlanState(firstStore))!.worktree, "dirt.txt"), "uncommitted\n");
  await mergeAndLand(waveB.id, await commitOnPlanBranch(secondStore, "dependent"));
  expect((await readPlanState(firstStore))!.landingFailure).not.toBeNull();
  expect([await isPlanLanded(firstStore), await isPlanLanded(secondStore)]).toEqual([false, false]);
  expect(await targets()).toEqual(targetsBefore);
});

test("a plan whose waiting specification's cross-repository dependency was cancelled notes the supervisor once", async () => {
  const { first, waveA } = await crossRepoPlan("stuck");
  await appendWaveEvent(waveA.id, { kind: "stage", stage: "cancelled", reason: null });
  const stuckNotes = async () => (await readWave(waveA.id)).events.filter((event) => event.kind === "note" && event.by === "plan_failed");

  expect((await startApprovedPlan(first, "stuck", {})).waiting).toEqual(["specification-2"]);
  const notes = await stuckNotes();
  expect(notes).toHaveLength(1);
  for (const named of ["specification-2", "specification-1", first, "cancelled"]) expect(JSON.stringify(notes[0])).toContain(named);

  await startApprovedPlan(first, "stuck", {});
  expect(await stuckNotes()).toHaveLength(1);
});

test("approval notes on the later declared wave the specifications of its repository it has no builds-on path to, once", async () => {
  const cases: { name: string; links: Record<string, string[]>; noted: string[] }[] = [
    { name: "unlinked", links: { a: [], b: [] }, noted: ["specification-1", "specification-2"] },
    { name: "direct", links: { a: [], b: ["a"] }, noted: [] },
    { name: "transitive", links: { a: [], c: ["a"], b: ["c"] }, noted: [] },
  ];
  for (const { name, links, noted } of cases) {
    const repo = await approvalRepo(`unlinked-${name}`);
    const brainstorm = await openBrainstorm(repo);
    const ids: Record<string, string> = {};
    for (const [key, from] of Object.entries(links)) {
      const item = await brainstorm.logs.specification.add(specification("p", `feat: ${key}`, { from: from.map((dependency) => ids[dependency]) }), "user");
      ids[key] = item.id;
    }
    await brainstorm.logs.plan.add({ plan_name: "p", approved: "yes" }, "user");
    const planNotes = async () => {
      const waves = await listWaves({ repo });
      return waves.flatMap(({ declaration, events }) => events.filter((event) => event.kind === "note" && event.by === "plan").map((event) => ({ tag: declaration.tag, event })));
    };

    const { declared } = await startApprovedPlan(repo, "p", {});
    const notes = await planNotes();
    const expected = noted.length === 0 ? [] : [declared.at(-1)!];
    expect(notes.map((note) => note.tag)).toEqual(expected);
    for (const id of noted) expect(JSON.stringify(notes[0].event)).toContain(id);

    expect((await startApprovedPlan(repo, "p", {})).declared).toEqual([]);
    expect(await planNotes()).toHaveLength(notes.length);
  }
});

test("brainstorm.open marks the calling session idempotently and refuses a call without a session", async () => {
  const repo = makeRepo();
  const first = (await callAction("brainstorm.open", { repo }, { cwd: repo, origin: "s1" })) as { repo: string; store: string; seqs: Record<string, number> };
  expect(findBrainstorm(repo)).not.toBeNull();
  expect(brainstormSession("s1")).toEqual({ repo, store: brainstormStore(repo), seqs: first.seqs });
  expect(Object.keys(first.seqs).toSorted()).toEqual([...BRAINSTORM_RECORDS].toSorted());
  expect(await callAction("brainstorm.open", { repo }, { cwd: repo, origin: "s1" })).toEqual(first);
  const marks = join(factoryHome(), "brainstorm-sessions");
  const marksBefore = readdirSync(marks);
  await expectError(callAction("brainstorm.open", { repo }, { cwd: repo }), "invalid");
  expect(readdirSync(marks)).toEqual(marksBefore);
});

test("brainstorm.call stores the reason on the edit's log line", async () => {
  const repo = makeRepo();
  const brainstorm = await openBrainstorm(repo);
  const decision = await brainstorm.logs.decision.add({ title: "d", text: "t" }, "user");
  await callAction("brainstorm.call", { repo, record: "decision", op: "edit", id: decision.id, based_on_seq: decision.seq, reason: "owner changed his mind", data: { text: "u" } }, { origin: "view-session" });
  const lines = readFileSync(brainstorm.logs.decision.file, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line) as { op: string; reason?: string });
  expect(lines.at(-1)).toMatchObject({ op: "edit", reason: "owner changed his mind" });
});

test("an interface approval gives the plan's waves the view's session; a call without a session is refused and writes nothing", async () => {
  const approveInNewPlan = async (planName: string, origin: string | undefined) => {
    const repo = await approvalRepo(planName);
    const brainstorm = await openBrainstorm(repo);
    await brainstorm.logs.specification.add(specification(planName, "feat: a"), "user");
    const plan = await brainstorm.logs.plan.add({ plan_name: planName, approved: "no" }, "user");
    return { repo, plan, approve: () => callAction("brainstorm.call", { repo, record: "plan", op: "edit", id: plan.id, based_on_seq: plan.seq, data: { approved: "yes" } }, { cwd: repo, origin }) };
  };
  const waveOrigin = async (repo: string, planName: string) => (await planWaves(repo, `${basename(repo)}/${planName}`))[0].origin;

  const viewSession = await approveInNewPlan("viewed", "view-session");
  await viewSession.approve();
  expect(await waveOrigin(viewSession.repo, "viewed")).toBe("view-session");

  const sessionless = await approveInNewPlan("sessionless", undefined);
  expect((await failure(sessionless.approve())).code).toBe("invalid");
  expect((await (await openBrainstorm(sessionless.repo)).logs.plan.get(sessionless.plan.id))?.approved).toBe("no");
});
