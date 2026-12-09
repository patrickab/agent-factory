/** Contracts (`contracts.ts`, `core-contracts.ts`): `waves.start` contracts, the launch prefix, `contracts.apply`, the runner's check, over the memory-store library under the case's root. */
import { beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { contractChanges, contractCheck, contractKind, contractsForLaunch, contractsPrefix, onlyAdds, readContract, stampOf, type ContractChange, type ContractFacts } from "./contracts.ts";
import { waveContracts, writeWaveContract } from "./core-contracts.ts";
import { callAction } from "./core.ts";
import { caseDir, expectError, fakeRecord, git, makeRepo, prompts, RUN, until, TASK_ENTRY, useCoreFixture, writeSession } from "./core-test-kit.ts";
import { read } from "./store.ts";
import { readStore, writeStore } from "./store-test-kit.ts";
import { readTask, writeTask, type TaskRecord } from "./tasks.ts";
import { appendWaveEvent, createWave, readWave, untoldContractChanges, type WaveView } from "./waves.ts";

useCoreFixture();

const STORE = "team/plan";
const ID_4 = `abc40000-${RUN}-4000-8000-000000000004`;
let storeRoot: string;

beforeEach(() => {
  storeRoot = join(caseDir, "stores");
  process.env.MEMORY_STORE_ROOT = storeRoot;
  writeStore(storeRoot, STORE, {
    memories: { "run/contract/api/answer": ["{ok}"], "run/contract/api/errors/codes": ["400 and 404"], "map/other": ["not a contract"] },
    docs: { "run/contract/core.md": "core rules", "run/contract/one.md": "one document" },
  });
});

async function registeredRepo(): Promise<string> {
  const repo = makeRepo();
  await callAction("repos.add", {}, { cwd: repo });
  return repo;
}

describe("reading a contract", () => {
  const cases = [
    { name: "api", kind: "facts", paths: ["run/contract/api/answer", "run/contract/api/errors/codes"] },
    { name: "one", kind: "document", paths: ["run/contract/one.md"] },
    { name: "gone", kind: null, paths: [] },
  ] as const;

  test.each(cases)("$name reads as memory-store renders it, with and without ids", async ({ name, kind, paths }) => {
    expect(await contractKind(STORE, name)).toBe(kind);
    for (const withIds of [false, true]) {
      const rendered = await read(STORE, paths, withIds);
      expect(await readContract(STORE, name, withIds)).toEqual(new Map(paths.map((path, index) => [path, rendered[index]!])));
    }
  });

  test("a fact file holding invalid JSON throws, naming store, contract and path", async () => {
    const brokenDir = join(storeRoot, STORE, "run/contract/broken");
    mkdirSync(brokenDir, { recursive: true });
    writeFileSync(join(brokenDir, "fact.json"), "{ not json");
    const message = await readContract(STORE, "broken").then(
      () => "",
      (error: Error) => error.message,
    );
    for (const part of [STORE, "broken", "run/contract/broken/fact"]) expect(message).toContain(part);
  });
});

describe("waves.start contracts", () => {
  const start = (repo: string, extra: Record<string, unknown>) =>
    callAction("waves.start", { tag: "team/w1", title: "feat: Wave", request: "review it", tasks: [{ key: "a", title: "feat: Task a", request: "do a" }], ...extra }, { cwd: repo, origin: "session-0" });

  test("a wave without contracts reads no store and stores none", async () => {
    const repo = await registeredRepo();
    process.env.MEMORY_STORE_ROOT = join(caseDir, "no-stores");
    const { wave } = (await start(repo, { plan: STORE })) as { wave: WaveView };
    expect("contracts" in wave).toBe(false);
  });

  test("a contract listed twice is listed once, core first even when named after another", async () => {
    expect(await waveContracts(STORE, ["api", "core", "api"])).toEqual(["core", "api"]);
    expect(await waveContracts(STORE, ["one", "one"])).toEqual(["core", "one"]);
    const { prefix } = await contractsForLaunch(STORE, ["core", "api"], []);
    expect(prefix.split("\n").filter((line) => line.startsWith("- api:"))).toHaveLength(1);
  });
});

describe("the launch prefix", () => {
  test("a referenced fact is shown in full, a missing one named, the wave's other contracts listed with their read command", async () => {
    const { prefix, stamps } = await contractsForLaunch(STORE, ["core", "api"], [{ name: "api", fact: "answer" }, { name: "api", fact: "nope" }, { name: "gone" }]);
    expect(prefix).toContain("{ok}");
    expect(prefix).not.toContain("400 and 404");
    expect(prefix).toContain("run/contract/api/nope");
    expect(prefix).toContain("gone");
    const readCommands = prefix.split("\n").filter((line) => line.includes(": memory-store read "));
    expect(readCommands.map((line) => line.split(":")[0])).toEqual(["- core"]);
    expect(Object.keys(stamps).sort()).toEqual(["api", "core"]);
    const whole = await contractsForLaunch(STORE, [], [{ name: "api" }]);
    expect(whole.prefix).toContain("{ok}");
    expect(whole.prefix).toContain("400 and 404");
  });

  test("a structured wave task's start payload holds its referenced contract fact, the read command of the other contract and its map paths", async () => {
    const repo = await registeredRepo();
    writeStore(storeRoot, basename(repo), { memories: { "map/waves/x": ["MAP-FACT-TEXT"] }, docs: {}, dirs: ["map"], descriptions: { "map/waves/x": "x" } });
    const task = { key: "a", title: "feat: Task a", change: "Build a", contracts: [{ name: "api", fact: "answer" }], facts: ["map/waves/x"], tests: [] };
    const started = (await callAction("waves.start", { tag: "team/w1", title: "feat: Wave", request: "r", plan: STORE, contracts: ["one", "api"], tasks: [task] }, { cwd: repo, origin: "session-0" })) as { wave: WaveView };
    const taskId = async () => ((await callAction("waves.get", { id: started.wave.id })) as { wave: WaveView }).wave.tasks[0].taskId;
    await until(async () => (await taskId()) !== null, 20_000);
    const record = await readTask((await taskId()) as string);
    const { prefix, facts } = JSON.parse(record.start.slice("/factory start ".length)) as { prefix: string; facts: string[] };
    expect(prefix).toContain("{ok}");
    expect(prefix).not.toContain("MAP-FACT-TEXT");
    expect(facts).toEqual(["map/waves/x"]);
    expect(prefix).toContain(`memory-store read ${STORE} run/contract/one.md`);
    expect(Object.keys(record.contracts ?? {}).sort()).toEqual(["api", "core", "one"]);
  }, 30_000);
});

describe("contracts.apply", () => {
  test("an op that changes nothing tells nobody", async () => {
    const answer = (await callAction("contracts.apply", { store: STORE, name: "one", op: { op: "write_doc", text: "one document" } })) as { changed: string[]; done: unknown[] };
    expect(answer).toMatchObject({ changed: [], done: [] });
  });

  test("refusals leave no wave and no fact", async () => {
    const repo = await registeredRepo();
    const start = (extra: Record<string, unknown>) =>
      callAction("waves.start", { tag: "team/w1", title: "feat: Wave", request: "r", tasks: [{ key: "a", title: "feat: Task a", request: "do a" }], ...extra }, { cwd: repo, origin: "session-0" });
    await expectError(start({ contracts: ["api"] }), "refused");
    await expectError(start({ plan: STORE, contracts: ["../x"] }), "invalid");
    await expectError(start({ plan: STORE, contracts: ["api", "nope"] }), "refused");
    const apply = (params: Record<string, unknown>) => callAction("contracts.apply", { store: STORE, name: "api", ...params });
    await expectError(apply({ name: "../x", op: { op: "add", path: "a", text: "t" } }), "invalid");
    await expectError(apply({ op: { op: "drop", path: "a" } }), "invalid");
    await expectError(apply({ op: { op: "add", path: "../core.md", text: "t" } }), "invalid");
    await expectError(apply({ name: "one", op: { op: "add", path: "a", text: "t" } }), "refused");
    await expectError(apply({ op: { op: "update", path: "missing", id: "x", text: "t" } }), "failed");
    expect(readStore(storeRoot, STORE).memories["run/contract/api/a"]).toBeUndefined();
    expect(((await callAction("waves.list", {})) as { waves: WaveView[] }).waves).toEqual([]);
  });

  test("contracts.apply on a missing contract creates it", async () => {
    const apply = (name: string, op: Record<string, unknown>) => callAction("contracts.apply", { store: STORE, name, op });
    await apply("fresh-dir", { op: "add", path: "a", text: "fact text" });
    expect([...(await readContract(STORE, "fresh-dir")).values()].join("")).toContain("fact text");
    await apply("fresh-doc", { op: "write_doc", text: "doc text" });
    expect([...(await readContract(STORE, "fresh-doc")).values()].join("")).toContain("doc text");
  });

  test("fact ops: a new path gets a description, a lone fact needs no id, several do", async () => {
    const apply = (op: Record<string, unknown>) => callAction("contracts.apply", { store: STORE, name: "api", op }) as Promise<{ fact?: { path: string; id: string } }>;
    const factsAt = (path: string) => readStore(storeRoot, STORE).memories[`run/contract/api/${path}`] ?? [];
    const added = await apply({ op: "add", path: "lone", text: "first" });
    expect(added.fact?.path).toBe("run/contract/api/lone");
    expect(typeof added.fact?.id).toBe("string");
    const cases: [Record<string, unknown>, string, string[]][] = [
      [{ op: "update", path: "lone", text: "second" }, "lone", ["second"]],
      [{ op: "update", path: "lone", id: added.fact?.id, text: "third" }, "lone", ["third"]],
      [{ op: "retire", path: "lone" }, "lone", []],
    ];
    for (const [op, path, texts] of cases) {
      await apply(op);
      expect(factsAt(path)).toEqual(texts);
    }
    await apply({ op: "add", path: "two", text: "a" });
    await apply({ op: "add", path: "two", text: "b" });
    await expectError(apply({ op: "update", path: "two", text: "c" }), "invalid");
  });

  test("an apply racing a launch: a launched task without its task event yet is told by the apply, or by its check when its session has not started", async () => {
    const repo = await registeredRepo();
    const wave = `cafe0000-${RUN}-4000-8000-00000000000c`;
    const asked = `abc50000-${RUN}-4000-8000-000000000005`;
    const starting = `abc60000-${RUN}-4000-8000-000000000006`;
    const stamp = stampOf(await readContract(STORE, "api"));
    const declaration = { id: wave, repo, tag: "team/w3", plan: STORE, title: "feat: w", request: "r", branch: "main-team-w3", target: "main", base: "abc", origin: "session-0", createdAt: "2026-01-01T00:00:00.000Z", overrides: {}, contracts: ["core", "api"] };
    await createWave(declaration);
    await appendWaveEvent(wave, { kind: "tasks", tasks: [{ key: "ask", title: "feat: Task ask", request: "do ask", after: [], id: asked }, { key: "new", title: "feat: Task new", request: "do new", after: [], id: starting }] });
    await appendWaveEvent(wave, { kind: "stage", stage: "building", reason: null });
    for (const [key, id] of [["ask", asked], ["new", starting]]) {
      // Launched with the contract as it was: the record is written, its `task` event is not.
      await appendWaveEvent(wave, { kind: "launch", key });
      const record: TaskRecord = { ...fakeRecord(id, repo), plan: STORE, wave, contracts: { api: stamp } };
      record.sessionDir = join(caseDir, "sessions", key);
      await writeTask(record);
    }
    writeSession(await readTask(asked), [TASK_ENTRY, { type: "custom", customType: "factory-state", timestamp: "2026-01-01T00:00:00.000Z", data: { state: "waiting_answer", round: 1, reason: "start" } }]);

    const answer = (await callAction("contracts.apply", { store: STORE, name: "api", op: { op: "update", path: "answer", id: "f0", text: "{ok, raced}" } })) as { kept: { key: string }[] };
    expect(answer.kept.map((task) => task.key)).toEqual(["ask"]);
    expect((await readTask(asked)).contractNotes).toHaveLength(1);
    // No session yet: its stamp is the launch's; the check before its first coder turn says it, once.
    const note = await contractCheck((await readTask(starting)).sessionId);
    expect([note?.includes("run/contract/api/answer"), note?.includes("{ok, raced}")]).toEqual([true, true]);
    expect(await contractCheck((await readTask(starting)).sessionId)).toBeNull();
  });

  test("a merged wave listing the contract is neither listed nor given an event", async () => {
    const repo = await registeredRepo();
    const wave = `cafe0000-${RUN}-4000-8000-00000000000d`;
    const id = `abc70000-${RUN}-4000-8000-000000000007`;
    await createWave({ id: wave, repo, tag: "team/old", plan: STORE, title: "feat: w", request: "r", branch: "main-team-old", target: "main", base: "abc", origin: "session-0", createdAt: "2026-01-01T00:00:00.000Z", overrides: {}, contracts: ["api"] });
    await appendWaveEvent(wave, { kind: "tasks", tasks: [{ key: "a", title: "feat: Task a", request: "do a", after: [], id }] });
    await appendWaveEvent(wave, { kind: "task", key: "a", taskId: id, sessionId: `session-${id}` });
    const record: TaskRecord = { ...fakeRecord(id, repo), plan: STORE, wave };
    await writeTask(record);
    writeSession(record, [TASK_ENTRY, { type: "custom", customType: "factory-state", timestamp: "2026-01-01T00:00:00.000Z", data: { state: "done", round: 1, reason: "r" } }]);
    await appendWaveEvent(wave, { kind: "stage", stage: "merged", reason: null });
    const answer = (await callAction("contracts.apply", { store: STORE, name: "api", op: { op: "update", path: "answer", id: "f0", text: "{changed}" } })) as { done: unknown[] };
    expect(answer.done).toEqual([]);
    expect((await readWave(wave)).events.some((event) => event.kind === "contract")).toBe(false);
  });
});

describe("a contract change on an orchestrated wave", () => {
  test("reaches its orchestrator only: the coder is told nothing and its check stays silent", async () => {
    const repo = await registeredRepo();
    const wave = `cafe0000-${RUN}-4000-8000-00000000000f`;
    const id = `abc90000-${RUN}-4000-8000-000000000009`;
    await createWave({ id: wave, repo, tag: "team/wo", plan: STORE, goal: "g", title: "feat: w", request: "r", branch: "main-team-wo", target: "main", base: "abc", origin: "session-0", createdAt: "2026-01-01T00:00:00.000Z", overrides: {}, contracts: ["api"] });
    await appendWaveEvent(wave, { kind: "tasks", tasks: [{ key: "a", title: "feat: Task a", request: "do a", after: [], id }] });
    await appendWaveEvent(wave, { kind: "task", key: "a", taskId: id, sessionId: `session-${id}` });
    const record: TaskRecord = { ...fakeRecord(id, repo), plan: STORE, wave, contracts: { api: stampOf(await readContract(STORE, "api")) } };
    await writeTask(record);
    writeSession(record, [TASK_ENTRY, { type: "custom", customType: "factory-state", timestamp: "2026-01-01T00:00:00.000Z", data: { state: "waiting_answer", round: 1, reason: "start" } }]);

    const answer = (await callAction("contracts.apply", { store: STORE, name: "api", op: { op: "update", path: "answer", id: "f0", text: "{changed}" } })) as Record<string, { wave: string }[]>;
    expect(answer.orchestrators.map((told) => told.wave)).toEqual([wave]);
    expect([answer.notified, answer.kept, answer.done]).toEqual([[], [], []]);
    expect((await readTask(id)).contractNotes).toBeUndefined();
    expect(await contractCheck(record.sessionId)).toBeNull();
    const events = (await readWave(wave)).events.filter((event) => event.kind === "contract");
    expect(events.map((event) => event.kind === "contract" && event.done)).toEqual([[]]);
  });

  test("an orchestrator's write tells the other orchestrators, not its own", async () => {
    const repo = makeRepo();
    const [writer, other] = ["0000000000c1", "0000000000d2"].map((suffix) => `cafe0000-${RUN}-4000-8000-${suffix}`);
    for (const [id, tag] of [[writer, "team/wc"], [other, "team/wd"]]) {
      await createWave({ id, repo, tag, plan: STORE, goal: "g", title: "w", request: "r", branch: `main-${tag.replace("/", "-")}`, target: "main", base: "abc", origin: "session-0", createdAt: "2026-01-01T00:00:00.000Z", overrides: {}, contracts: ["api"] });
    }
    const answer = (await writeWaveContract(writer, STORE, "api", { op: "add", path: "limits", description: "limits", text: "100 per minute" })) as { orchestrators: { wave: string }[] };
    expect(answer.orchestrators.map((told) => told.wave)).toEqual([other]);
  });
});

describe("the runner's check", () => {
  async function blockedTask(repo: string): Promise<TaskRecord> {
    const record: TaskRecord = { ...fakeRecord(ID_4, repo), plan: STORE, contracts: { api: stampOf(await readContract(STORE, "api")) } };
    git(repo, "branch", record.branch, "main");
    await writeTask(record);
    writeSession(record, [
      { type: "session", version: 3, id: record.sessionId, cwd: join(caseDir, "gone") },
      { ...TASK_ENTRY, data: { ...TASK_ENTRY.data, branch: record.branch } },
      { type: "custom", customType: "factory-state", timestamp: "2026-01-01T00:00:00.000Z", data: { state: "blocked", round: 1, reason: "gates" } },
    ]);
    return record;
  }

  test("a direct edit of the store is caught before the next coder turn: the facts that differ, said once", async () => {
    const repo = makeRepo();
    const record = await blockedTask(repo);
    expect(await contractCheck(record.sessionId)).toBeNull();
    const data = readStore(storeRoot, STORE);
    data.memories["run/contract/api/answer"] = ["{ok, edited}"];
    writeStore(storeRoot, STORE, data);
    rmSync(join(storeRoot, STORE, "run/contract/api/errors/codes.json"));

    await callAction("tasks.message", { id: ID_4, text: "go on" });
    await until(() => prompts().some((message) => message.startsWith("go on")), 20_000);
    const sent = prompts().find((message) => message.startsWith("go on")) as string;
    // The note names each fact that differs and its new text.
    expect(["run/contract/api/answer", "{ok, edited}", "run/contract/api/errors/codes"].every((fact) => sent.includes(fact))).toBe(true);
    expect((await readTask(ID_4)).contracts?.api).toEqual(stampOf(await readContract(STORE, "api")));
    expect(await contractCheck(record.sessionId)).toBeNull();
  }, 30_000);

  test("a direct edit is reported for the done tasks of a wave listing the contract", async () => {
    const repo = makeRepo();
    const record = await blockedTask(repo);
    const wave = `cafe0000-${RUN}-4000-8000-00000000000e`;
    const doneId = `abc80000-${RUN}-4000-8000-000000000008`;
    await createWave({ id: wave, repo, tag: "team/w5", plan: STORE, title: "w", request: "r", branch: "main-team-w5", target: "main", base: "abc", origin: "session-0", createdAt: "2026-01-01T00:00:00.000Z", overrides: {}, contracts: ["api"] });
    await appendWaveEvent(wave, { kind: "tasks", tasks: [{ key: "a", title: "Task a", request: "do a", after: [], id: doneId }] });
    await appendWaveEvent(wave, { kind: "task", key: "a", taskId: doneId, sessionId: `session-${doneId}` });
    const doneRecord: TaskRecord = { ...fakeRecord(doneId, repo), plan: STORE, wave };
    await writeTask(doneRecord);
    writeSession(doneRecord, [TASK_ENTRY, { type: "custom", customType: "factory-state", timestamp: "2026-01-01T00:00:00.000Z", data: { state: "done", round: 1, reason: "r" } }]);
    const data = readStore(storeRoot, STORE);
    data.memories["run/contract/api/answer"] = ["{ok, edited}"];
    writeStore(storeRoot, STORE, data);

    await contractCheck(record.sessionId);
    const events = (await readWave(wave)).events.filter((event) => event.kind === "contract");
    expect(events.map((event) => event.kind === "contract" && event.done)).toEqual([["a"]]);
  });

  test("a task without contracts reads no store", async () => {
    const record = fakeRecord(ID_4, makeRepo());
    await writeTask(record);
    process.env.MEMORY_STORE_ROOT = join(caseDir, "no-stores");
    expect(await contractCheck(record.sessionId)).toBeNull();
  });
});

describe("an orchestrator's contract write", () => {
  test("reaches the other waves listing the contract, never the writer's own orchestrator", async () => {
    const repo = makeRepo();
    const [writer, other] = ["0000000000a1", "0000000000b2"].map((suffix) => `cafe0000-${RUN}-4000-8000-${suffix}`);
    for (const [id, tag] of [[writer, "team/wa"], [other, "team/wb"]]) {
      await createWave({ id, repo, tag, plan: STORE, title: "w", request: "r", branch: `main-${tag.replace("/", "-")}`, target: "main", base: "abc", origin: "session-0", createdAt: "2026-01-01T00:00:00.000Z", overrides: {}, contracts: ["api"] });
    }
    await writeWaveContract(writer, STORE, "api", { op: "add", path: "limits", description: "limits", text: "100 per minute" });

    const otherEvents = (await readWave(other)).events;
    expect(otherEvents.findLast((event) => event.kind === "contract")).toMatchObject({ name: "api", orchestrator: writer, changes: [{ path: "run/contract/api/limits", old: null }] });
    expect(untoldContractChanges(otherEvents, other)).toHaveLength(1);
    expect(untoldContractChanges((await readWave(writer)).events, writer)).toEqual([]);
  });
});

describe("the changed parts of a contract", () => {
  const DOC = "run/contract/one.md";
  const TWO_SECTIONS = "# First\nalpha\nbeta\n\n## Second\ngamma\ndelta";
  const doc = (text: string): ContractFacts => new Map([[DOC, text]]);

  test.each<[string, ContractFacts, ContractFacts, Partial<ContractChange>[]]>([
    ["a fact added", new Map(), new Map([["run/contract/api/a", "x"]]), [{ path: "run/contract/api/a", old: null, new: "x" }]],
    ["a fact gone", new Map([["run/contract/api/a", "x"]]), new Map(), [{ path: "run/contract/api/a", old: "x", new: null }]],
    ["one line changed", doc(TWO_SECTIONS), doc(TWO_SECTIONS.replace("delta", "DELTA")), [{ path: DOC, section: "Second", old: "delta", new: "DELTA" }]],
    [
      "a line and a section appended",
      doc(TWO_SECTIONS),
      doc(`${TWO_SECTIONS.replace("beta", "beta\nadded")}\n\n## Third\nepsilon`),
      [{ path: DOC, section: "First", old: null, new: "added" }, { path: DOC, section: "Third", old: null }],
    ],
    [
      "a line changed under each heading",
      doc(TWO_SECTIONS),
      doc(TWO_SECTIONS.replace("alpha", "ALPHA").replace("gamma", "GAMMA")),
      [{ path: DOC, section: "First", old: "alpha", new: "ALPHA" }, { path: DOC, section: "Second", old: "gamma", new: "GAMMA" }],
    ],
    ["a line removed without a heading", doc("one\ntwo\nthree"), doc("one\nthree"), [{ path: DOC, old: "two", new: null }]],
  ])("%s", (_name, before, after, expected) => {
    const changes = contractChanges(before, after);
    expect(changes).toMatchObject(expected);
    expect(changes).toHaveLength(expected.length);
    if (expected.every((change) => change.old === null)) expect(onlyAdds(changes)).toBe(true);
    if (!expected.some((change) => "section" in change)) expect(changes.every((change) => !("section" in change))).toBe(true);
  });

  test("an addition lists no done task, a change of existing text does; a started task gets only the changed part", async () => {
    const repo = await registeredRepo();
    const text = "# Rules\nkeep it small\nno fallbacks\n\n## Shapes\nanswer is ok\nerrors are codes";
    await callAction("contracts.apply", { store: STORE, name: "one", op: { op: "write_doc", text } });
    const wave = `cafe0000-${RUN}-4000-8000-00000000000f`;
    const doneId = `abc90000-${RUN}-4000-8000-000000000009`;
    await createWave({ id: wave, repo, tag: "team/w6", plan: STORE, title: "w", request: "r", branch: "main-team-w6", target: "main", base: "abc", origin: "session-0", createdAt: "2026-01-01T00:00:00.000Z", overrides: {}, contracts: ["one"] });
    await appendWaveEvent(wave, { kind: "tasks", tasks: [{ key: "a", title: "Task a", request: "do a", after: [], id: doneId }, { key: "b", title: "Task b", request: "do b", after: [], id: ID_4 }] });
    await appendWaveEvent(wave, { kind: "task", key: "a", taskId: doneId, sessionId: `session-${doneId}` });
    await appendWaveEvent(wave, { kind: "task", key: "b", taskId: ID_4, sessionId: `session-${ID_4}` });
    const doneRecord: TaskRecord = { ...fakeRecord(doneId, repo), plan: STORE, wave };
    await writeTask(doneRecord);
    writeSession(doneRecord, [TASK_ENTRY, { type: "custom", customType: "factory-state", timestamp: "2026-01-01T00:00:00.000Z", data: { state: "done", round: 1, reason: "r" } }]);
    const blocked: TaskRecord = { ...fakeRecord(ID_4, repo), plan: STORE, wave, contracts: { one: stampOf(await readContract(STORE, "one")) } };
    await writeTask(blocked);
    writeSession(blocked, [TASK_ENTRY, { type: "custom", customType: "factory-state", timestamp: "2026-01-01T00:00:00.000Z", data: { state: "blocked", round: 1, reason: "gates" } }]);
    type Answer = { done: { key: string }[]; changes: ContractChange[] };
    const lastEvent = async () => (await readWave(wave)).events.filter((event) => event.kind === "contract").at(-1) as { done: string[]; changes: ContractChange[] };

    const appended = `${text}\n\n## Limits\nat most ten parts`;
    const added = (await callAction("contracts.apply", { store: STORE, name: "one", op: { op: "write_doc", text: appended } })) as Answer;
    expect([added.done, onlyAdds(added.changes), added.changes.length > 0]).toEqual([[], true, true]);
    expect(await lastEvent()).toMatchObject({ done: [], changes: added.changes });
    const addedNotes = (await readTask(ID_4)).contractNotes ?? [];
    expect(addedNotes).toHaveLength(1);
    expect([addedNotes[0]?.includes("at most ten parts"), addedNotes[0]?.includes("keep it small")]).toEqual([true, false]);
    expect((await readTask(ID_4)).contracts?.one).toEqual(stampOf(await readContract(STORE, "one")));

    const changed = (await callAction("contracts.apply", { store: STORE, name: "one", op: { op: "write_doc", text: appended.replace("answer is ok", "answer is ok or raced") } })) as Answer;
    expect(changed.done.map((task) => task.key)).toEqual(["a"]);
    expect((await lastEvent()).done).toEqual(["a"]);
    const note = (await readTask(ID_4)).contractNotes?.at(-1) ?? "";
    expect(["answer is ok", "answer is ok or raced", "Shapes"].every((part) => note.includes(part))).toBe(true);
    expect(note.includes("keep it small")).toBe(false);
    // The stamps were stored: the check finds no direct edit, so it logs no further event.
    const eventCount = (await readWave(wave)).events.length;
    await contractCheck(blocked.sessionId);
    expect((await readWave(wave)).events.length).toBe(eventCount);
  });
});

test("contractsPrefix renders the plan's contracts before the wave's, whatever order they were listed in", () => {
  const api: ContractFacts = new Map([["run/contract/api/b", "B"], ["run/contract/api/a", "A"]]);
  const wave: ContractFacts = new Map([["run/contract/wave-x/f", "F"]]);
  const other: ContractFacts = new Map([["run/contract/other/o", "O"]]);
  const forward = contractsPrefix(STORE, new Map([["wave-x", wave], ["api", api], ["other", other]]), [{ name: "wave-x" }, { name: "api", fact: "b" }, { name: "api", fact: "a" }]);
  const backward = contractsPrefix(STORE, new Map([["other", other], ["api", api], ["wave-x", wave]]), [{ name: "api", fact: "a" }, { name: "api", fact: "b" }, { name: "wave-x" }]);
  expect(backward).toBe(forward);
  expect(forward.indexOf("### api")).toBeLessThan(forward.indexOf("### wave-x"));
  expect(forward).toContain(`- other: memory-store read ${STORE} run/contract/other/o`);
});
