import { expect } from "bun:test";
import { existsSync, readdirSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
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
import { appendWaveEvent, listWaves, readWave } from "../wave/wave-store.ts";
import { memoryStoreRoot } from "../base/store.ts";
import type { Item } from "memory-store";
import { factoryHome } from "../base/settings.ts";

useCoreFixture();
const test = caseTests();

type LogView = { seq: number; items: Item[] };
type BrainstormView = { repo: string; store: string; logs: Record<string, LogView>; graph: { nodes: { id: string; status: string }[] } };

const call = async (repo: string, tool: string, args: Record<string, unknown>) => {
  const [record, op] = tool.split("_");
  const { id, based_on_seq, ...data } = args;
  return ((await callAction("brainstorm.call", { repo, record, op, id, based_on_seq, data })) as { item: Item | null }).item;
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
    expect((await failure(callAction("brainstorm.call", { repo, ...params }))).code).toBe(code);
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

  await callAction("brainstorm.call", { repo, record: "plan", op: "edit", id: plan.id, based_on_seq: plan.seq, data: { approved: "yes" } });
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

  const edited = (await callAction("brainstorm.call", { repo, record: "specification", op: "edit", id: a.id, based_on_seq: a.seq, data: { priority: 3 } })) as { started: { declared: string[] } };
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
    (await callAction("brainstorm.call", { repo, record: "specification", op: "edit", id: item.id, based_on_seq: item.seq, data })) as { started: { updated: string[] } };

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

test("approval refuses a plan with an unconventional title or an open question, leaving the approval written and nothing started", async () => {
  const cases = [
    { name: "title", title: "do b", isQuestionOpen: false, reason: "conventional" },
    { name: "question", title: "feat: b", isQuestionOpen: true, reason: "question-1" },
  ];
  for (const setup of cases) {
    const repo = await approvalRepo(`refused-${setup.name}`);
    const brainstorm = await openBrainstorm(repo);
    const idea = await brainstorm.logs.idea.add({ title: "i", text: "t" }, "user");
    if (setup.isQuestionOpen) await brainstorm.logs.question.add({ title: "open", text: "t", from: [idea.id] }, "user");
    await brainstorm.logs.specification.add(specification("p", setup.title, { from: [idea.id] }), "user");
    const plan = await brainstorm.logs.plan.add({ plan_name: "p", approved: "no" }, "user");

    const refusal = await failure(callAction("brainstorm.call", { repo, record: "plan", op: "edit", id: plan.id, based_on_seq: plan.seq, data: { approved: "yes" } }));
    expect(["refused", "invalid"]).toContain(refusal.code);
    expect(refusal.message).toContain(setup.reason);
    expect((await brainstorm.logs.plan.state())[0].approved).toBe("yes");
    expect(existsSync(join(memoryStoreRoot(), `${basename(repo)}/p`))).toBe(false);
    expect(await listWaves({ repo })).toEqual([]);
    if (!setup.isQuestionOpen) continue;

    await brainstorm.logs.decision.add({ title: "d", text: "t", from: ["question-1"] }, "user");
    const approved = (await brainstorm.logs.plan.state())[0];
    await callAction("brainstorm.call", { repo, record: "plan", op: "edit", id: approved.id, based_on_seq: approved.seq, data: { approved: "yes" } });
    expect(await listWaves({ repo })).toHaveLength(1);
  }
});

test("a specification building on one of another repository gets its wave once that wave merged and its store landed", async () => {
  const first = await approvalRepo("first");
  const second = await approvalRepo("second");
  const brainstorm = await openBrainstorm(first);
  const a = await brainstorm.logs.specification.add(specification("p", "feat: a"), "user");
  await brainstorm.logs.specification.add(specification("p", "feat: b", { from: [a.id], repo: second }), "user");
  await brainstorm.logs.plan.add({ plan_name: "p", approved: "yes" }, "user");

  expect(await startApprovedPlan(first, "p", {})).toEqual({ declared: ["p/specification-1"], updated: [], waiting: ["specification-2"] });
  const [firstStore, secondStore] = [`${basename(first)}/p`, `${basename(second)}/p`];
  expect([existsSync(join(memoryStoreRoot(), firstStore)), existsSync(join(memoryStoreRoot(), secondStore))]).toEqual([true, true]);
  expect(await planWaves(second, secondStore)).toEqual([]);

  const plan = (await readPlanState(firstStore))!;
  writeFileSync(join(plan.worktree, "landed.txt"), "landed\n");
  git(plan.worktree, "add", "landed.txt");
  git(plan.worktree, "commit", "-qm", "feat: a");
  const [waveA] = await planWaves(first, firstStore);
  await appendWaveEvent(waveA.id, { kind: "stage", stage: "merged", reason: null });
  await landFinishedPlan((await readWave(waveA.id)).fold, callFactoryTool);

  expect(await isPlanLanded(firstStore)).toBe(true);
  expect((await planWaves(second, secondStore)).map((wave) => [wave.tag, wave.specifications])).toEqual([["p/specification-2", ["specification-2"]]]);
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
  await callAction("brainstorm.call", { repo, record: "decision", op: "edit", id: decision.id, based_on_seq: decision.seq, reason: "owner changed his mind", data: { text: "u" } });
  const lines = readFileSync(brainstorm.logs.decision.file, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line) as { op: string; reason?: string });
  expect(lines.at(-1)).toMatchObject({ op: "edit", reason: "owner changed his mind" });
});

test("an interface approval gives the plan's waves the view's session, else the latest session that opened the brainstorm, else none", async () => {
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

  const marked = await approveInNewPlan("marked", undefined);
  await callAction("brainstorm.open", { repo: marked.repo }, { cwd: marked.repo, origin: "older" });
  await callAction("brainstorm.open", { repo: marked.repo }, { cwd: marked.repo, origin: "newer" });
  utimesSync(join(factoryHome(), "brainstorm-sessions", "older.json"), new Date(Date.now() + 60_000), new Date(Date.now() + 60_000));
  utimesSync(join(factoryHome(), "brainstorm-sessions", "newer.json"), new Date(Date.now() - 60_000), new Date(Date.now() - 60_000));
  await marked.approve();
  expect(await waveOrigin(marked.repo, "marked")).toBe("older");

  const unmarked = await approveInNewPlan("unmarked", undefined);
  await unmarked.approve();
  expect(await waveOrigin(unmarked.repo, "unmarked")).toBeNull();
});
