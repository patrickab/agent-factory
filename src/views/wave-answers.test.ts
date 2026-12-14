/** The answers of waves.list and waves.get (`wave-answers.ts`, `tree-input.ts`), over the fixture of `core-test-kit.ts`. */
import { describe, expect } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { callAction } from "../core.ts";
import { caseSerial, caseTests, expectError, fakeRecord, makeRepo, registeredRepo, RUN, taskEntry, taskId, TASK_ENTRY, useCoreFixture, waveId, type Listing, writeSession } from "../task/core-test-kit.ts";
import { ORCHESTRATOR_TURN_LOCK, orchestratorHome } from "../wave/orchestrator.ts";
import { lockFile } from "../base/lock.ts";
import type { OrchestratorView, TreeRow, WaveView } from "../answers.ts";
import { lookWave } from "../wave/wave-views.ts";
import { recordWaveKept } from "../wave/wave-kept.ts";
import { EMPTY_TABLE } from "./view-fixtures.ts";
import { writeMapReport } from "../agents/map-use.ts";
import { recordScoutState, scoutDir, writeScoutDeclaration } from "../agents/scouts.ts";
import type { AgentCaller } from "../agents/agent-runs.ts";
import { writeTask } from "../task/tasks.ts";
import { appendWaveEvent, createWave, RECENT_WAVES_MS } from "../wave/wave-store.ts";
import { seedOrchestratorRecord, writeScoutSession } from "../wave/wave-test-kit.ts";

useCoreFixture();

const test = caseTests();

describe("waves", () => {
  test("waves.list answers the orchestrator of an orchestrated wave with what it wrote, none for a wave declared with tasks", async () => {
    const repo = makeRepo();
    const declare = async (n: number, goal: string | undefined) => {
      const id = waveId(7, n);
      await createWave({ id, repo, tag: `plan/w${n}`, plan: "plan-store", ...(goal === undefined ? {} : { goal }), title: "feat: w", request: "r", branch: `main-plan-w${n}`, target: "main", base: "abc", origin: null, createdAt: new Date().toISOString(), overrides: {} });
      return id;
    };
    const orchestrated = await declare(1, "GOAL");
    const withTasks = await declare(2, undefined);
    await appendWaveEvent(withTasks, { kind: "tasks", tasks: [{ key: "t", title: "feat: T", request: "r", after: [], id: taskId(1) }] });
    const timestamp = new Date().toISOString();
    const calls = [
      { type: "toolCall", name: "contract_write", arguments: { name: "api", op: { fact: "f" } } },
      { type: "toolCall", name: "factory", arguments: { action: "waves.add", tasks: [{ key: "k", title: "feat: K" }] } },
    ];
    const session = [
      { type: "message", timestamp, message: { role: "user", content: [{ type: "text", text: "A wave needs orchestrating: its brief is in /x/brief.md, read it" }] } },
      { type: "message", timestamp, message: { role: "assistant", content: calls, usage: { input: 1, output: 1, cost: { total: 0.5 } } } },
    ];
    mkdirSync(orchestratorHome(orchestrated).dir, { recursive: true });
    writeFileSync(join(orchestratorHome(orchestrated).dir, `0_${orchestratorHome(orchestrated).sessionId}.jsonl`), session.map((entry) => JSON.stringify(entry)).join("\n"));
    await seedOrchestratorRecord(orchestrated);
    const { orchestrators } = (await callAction("waves.list", {}, { cwd: repo })) as { orchestrators: OrchestratorView[] };
    expect(orchestrators).toHaveLength(1);
    expect(orchestrators[0]).toMatchObject({ wave: orchestrated, tag: "plan/w1", usage: { cost: 0.5 }, doing: null, contracts: [{ name: "api" }], tasks: [{ key: "k" }] });
  });

  test("an orchestrator's doing and questions with their answers come from the wave's launches; a launch without a turn shows no subject", async () => {
    const repo = makeRepo();
    const id = waveId(7, 5);
    const at = (second: number) => `2026-01-01T00:00:0${second}.000Z`;
    await createWave({ id, repo, tag: "plan/w5", plan: "plan-store", goal: "GOAL", title: "feat: w", request: "r", branch: "main-plan-w5", target: "main", base: "abc", origin: null, createdAt: at(0), overrides: {} });
    const agent = { tier: "big" as const, model: "x/o", thinking: "low" as const };
    await appendWaveEvent(id, { at: at(1), kind: "orchestrator_launch", agent, turn: { task: "a", question: "Which?" } });
    await appendWaveEvent(id, { at: at(3), kind: "orchestrator_launch", agent });
    const message = (timestamp: string, role: string, text: string) => ({ type: "message", timestamp, message: { role, content: [{ type: "text", text }] } });
    const session = [message(at(2), "user", "PROMPT-1"), message(at(2), "assistant", "USE-X"), message(at(4), "user", "PROMPT-2"), message(at(4), "assistant", "ok")];
    const { dir, sessionId } = orchestratorHome(id);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, `0_${sessionId}.jsonl`), session.map((entry) => JSON.stringify(entry)).join("\n"));
    await seedOrchestratorRecord(id);
    await lockFile(join(dir, ORCHESTRATOR_TURN_LOCK), "a turn runs");
    const orchestratorOf = async () => ((await callAction("waves.list", {}, { cwd: repo })) as { orchestrators: OrchestratorView[] }).orchestrators[0];

    expect(await orchestratorOf()).toMatchObject({ doing: null, questions: [{ task: "a", question: "Which?", answer: "USE-X" }] });
    await appendWaveEvent(id, { at: at(5), kind: "orchestrator_launch", agent, turn: "relaying" });
    expect(await orchestratorOf()).toMatchObject({ doing: "relaying" });
    await appendWaveEvent(id, { at: at(6), kind: "orchestrator_launch", agent, turn: { task: "b", question: "Why?" } });
    expect(await orchestratorOf()).toMatchObject({ doing: { task: "b" } });
  });

  test("waves.list answers the tree and the agents table, with origin also the session's agents outside its waves", async () => {
    const repo = makeRepo();
    const store = `team/plan-${caseSerial()}`;
    const id = waveId(6, 1);
    await createWave({ id, repo, tag: "p/w1", plan: store, title: "feat: p/w1", request: "r", branch: "main-p-w1", target: "main", base: "abc", origin: "session-a", createdAt: new Date().toISOString(), overrides: {} });
    await appendWaveEvent(id, { kind: "tasks", tasks: [{ key: "t", title: "feat: T", request: "r", after: [], id: taskId(1) }] });
    const inWave = { ...fakeRecord(taskId(1), repo), wave: id, origin: "session-a" };
    const outsideA = { ...fakeRecord(taskId(2), repo), origin: "session-a" };
    const outsideB = { ...fakeRecord(taskId(3), repo), origin: "session-b" };
    for (const record of [inWave, outsideA, outsideB]) {
      await writeTask(record);
      writeSession(record, [TASK_ENTRY]);
    }
    await appendWaveEvent(id, { kind: "task", key: "t", taskId: inWave.id, sessionId: inWave.sessionId });
    const list = async (params: object) => (await callAction("waves.list", params, { cwd: repo })) as Listing;

    const all = await list({});
    expect(all.tree.now.map((row) => [row.id, row.name])).toEqual([[`now/wave:${id}`, basename(repo)]]);
    expect(all.tree.plans.map((row) => [row.id, row.rows.map((child) => child.id)])).toEqual([[`plans/plan:${store}`, [`plans/wave:${id}`]]]);
    const waveAgents = (await lookWave(id)).agents.map((agent) => agent.id);
    expect(all.agents.rows.map((agent) => agent.id)).toEqual(waveAgents);
    expect(waveAgents).toContain(`coder:${inWave.id}`);

    const sessionA = await list({ origin: "session-a", all: true });
    expect(sessionA.agents.rows.map((agent) => [agent.id, agent.wave])).toContainEqual([`coder:${outsideA.id}`, null]);

    const sessionB = await list({ origin: "session-b", all: true });
    expect(sessionB.waves).toEqual([]);
    expect(sessionB.tree).toMatchObject({ header: { perTask: { cost: null, time: null } } });
    expect(sessionB.tree.now.map((row) => row.id)).toEqual([`now/coder:${outsideB.id}`]);
    expect(sessionB.agents.rows.map((agent) => agent.id)).toEqual([`coder:${outsideB.id}`]);
  });

  test("waves.list {origin}: the waves a session declared; {open: true}: those not merged or cancelled; both with repo and tag", async () => {
    const repo = await registeredRepo();
    const wave = async (n: number, tag: string, origin: string | null, stage?: "merged" | "cancelled" | "blocked", waveRepo = repo) => {
      const id = `5a000000-${RUN}-4000-8000-00000000000${n}`;
      await createWave({ id, repo: waveRepo, tag, plan: null, title: `feat: wave ${tag}`, request: "r", branch: `main-${tag}`, target: "main", base: "abc", origin, createdAt: `2026-01-01T00:00:0${n}.000Z`, overrides: {} });
      if (stage !== undefined) await appendWaveEvent(id, { kind: "stage", stage, reason: stage === "blocked" ? "infra" : null });
    };
    await wave(1, "o/w1", "session-a", "merged");
    await wave(2, "o/w2", "session-a", "blocked");
    await wave(3, "o/w3", "session-b", "cancelled");
    await wave(4, "p/w4", "session-a");
    await wave(5, "o/w5", null, undefined, "/elsewhere");
    const list = async (params: object) => ((await callAction("waves.list", params, { cwd: repo })) as { waves: WaveView[] }).waves.map((wave) => wave.tag);
    expect(await list({ origin: "session-a" })).toEqual(["o/w1", "o/w2", "p/w4"]);
    expect(await list({ origin: "session-c" })).toEqual([]);
    expect(await list({ open: true })).toEqual(["o/w2", "p/w4", "o/w5"]);
    expect(await list({ open: false })).toEqual(["o/w1", "o/w2", "o/w3", "p/w4", "o/w5"]);
    expect(await list({ origin: "session-a", open: true, tag: "o" })).toEqual(["o/w2"]);
    expect(await list({ open: true, repo })).toEqual(["o/w2", "p/w4"]);
    await expectError(list({ origin: "" }), "invalid");
    await expectError(list({ open: "yes" }), "invalid");
  });

  test("waves.list {origin}: an ended wave outside the listing window stands in history from its fold, its plan row with the map of map-report.json", async () => {
    const repo = await registeredRepo();
    const store = `team/plan-${caseSerial()}`;
    const [recent, old, otherSession] = [waveId(7, 1), waveId(7, 2), waveId(7, 3)];
    const longAgo = new Date(Date.now() - 2 * RECENT_WAVES_MS).toISOString();
    const waves: [string, string, string, string | null][] = [[recent, "t/recent", "session-a", null], [old, "t/old", "session-a", store], [otherSession, "t/other", "session-b", null]];
    for (const [id, tag, origin, plan] of waves) {
      await createWave({ id, repo, tag, plan, title: `feat: ${tag}`, request: "r", branch: `main-${tag}`, target: "main", base: "abc", origin, createdAt: longAgo, overrides: {} });
    }
    await appendWaveEvent(recent, { kind: "stage", stage: "merged", reason: null });
    for (const id of [old, otherSession]) {
      await appendWaveEvent(id, { at: longAgo, kind: "stage", stage: "cancelled", reason: null });
      const run = { id: `reviewer:${id}`, type: "reviewer" as const, origin: null, plan: null, wave: id, task: null, started: longAgo, time: 0, usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, cost: 1.5 }, firstTurn: null, active: false };
      const tasks = ["a", "b"].map((key) => ({ key, id: `${key}-${id}`, role: "coder" as const, state: "done" as const, time: 0 }));
      await appendWaveEvent(id, { at: longAgo, kind: "kept", runs: [run], tasks, began: longAgo, ended: longAgo, table: EMPTY_TABLE });
    }
    const report = { pagesDelivered: 4, pagesCurrent: 3, confirms: 2, replacements: 1, refusedWrites: 0, pagesCited: 5, orchestratorReadsBeforeFirstTask: [] };
    await writeMapReport(store, report);

    const listing = (await callAction("waves.list", { origin: "session-a" }, { cwd: repo })) as Listing;
    expect(listing.waves.map((wave) => wave.id)).toEqual([recent]);
    const planRow = listing.tree.history.find((row) => row.kind === "plan")!;
    expect(planRow).toMatchObject({ id: `history/plan:${store}`, cost: 1.5, map: { pagesDelivered: 4, pagesCurrent: 3, pagesCited: 5, confirms: 2, replacements: 1, refusedWrites: 0 } });
    expect(planRow.rows.map((row) => [row.id, row.description, row.count])).toEqual([[`history/wave:${old}`, "t/old", { done: 2, total: 2, of: "tasks" }]]);
    expect(listing.tree.history.map((row) => row.id)).toEqual([`history/wave:${recent}`, `history/plan:${store}`]);
    expect(listing.tree.header.cost).toBe(1.5);
  });

  test("waves.list {origin}: the header and the agents totals cover the session's whole history whatever the listing window, the rows keep it; time per task is the mean over the ended plans' done tasks", async () => {
    const repo = await registeredRepo();
    const origin = `session-totals-${caseSerial()}`;
    const store = `team/plan-${caseSerial()}`;
    const longAgo = new Date(Date.now() - 2 * RECENT_WAVES_MS).toISOString();
    const scout = async (caller: AgentCaller, cost: number) => {
      const scoutId = crypto.randomUUID();
      const dir = scoutDir(caller, scoutId);
      await writeScoutDeclaration(dir, { id: scoutId, caller, repo, cwd: repo, concern: "c", questions: [], mapStore: "map", plan: null, writes: ["map/a/b"], length: "normal", commit: "c", agent: { tier: "small", model: "test/scout", thinking: null }, createdAt: longAgo });
      await writeScoutSession(dir, caller, { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, cost });
      await recordScoutState(dir, "done");
    };
    const [old, open] = [waveId(9, 1), waveId(9, 2)];
    await createWave({ id: old, repo, tag: "h/old", plan: store, title: "feat: old", request: "r", branch: "main-h-old", target: "main", base: "abc", origin, createdAt: longAgo, overrides: {} });
    const minutesAfterEntry = (minutes: number) => new Date(Date.parse(TASK_ENTRY.timestamp) + minutes * 60_000).toISOString();
    const doneAfter = (minutes: number) => ({ type: "custom", customType: "factory-state", timestamp: minutesAfterEntry(minutes), data: { state: "done", round: 1, reason: "" } });
    const coder = { ...fakeRecord(taskId(1), repo), wave: old, origin, createdAt: longAgo };
    await writeTask(coder);
    writeSession(coder, [
      TASK_ENTRY,
      { type: "message", timestamp: TASK_ENTRY.timestamp, message: { role: "assistant", content: [{ type: "text", text: "work" }], usage: { input: 10, output: 1, cost: { total: 0.5 } } } },
      doneAfter(2),
    ]);
    await appendWaveEvent(old, { kind: "tasks", tasks: [{ key: "t", title: coder.title, request: "r", after: [], id: coder.id }] });
    await appendWaveEvent(old, { kind: "task", key: "t", taskId: coder.id, sessionId: coder.sessionId });
    await scout({ kind: "wave", id: old }, 0.1);
    await scout({ kind: "plan", id: store }, 0.2);
    await appendWaveEvent(old, { at: longAgo, kind: "stage", stage: "merged", reason: null });
    await createWave({ id: open, repo, tag: "h/open", plan: null, title: "feat: open", request: "r", branch: "main-h-open", target: "main", base: "abc", origin, createdAt: new Date().toISOString(), overrides: {} });
    const standalone = { ...fakeRecord(taskId(2), repo), origin };
    await writeTask(standalone);
    writeSession(standalone, [TASK_ENTRY, doneAfter(4)]);

    const list = async (params: object) => (await callAction("waves.list", { origin, ...params }, { cwd: repo })) as Listing;
    const windowed = await list({});
    const all = await list({ all: true });
    expect(windowed.waves.map((wave) => wave.id)).toEqual([open]);
    expect(windowed.tree.header).toEqual(all.tree.header);
    const totalsCount = windowed.agents.totals.reduce((sum, entry) => sum + entry.count, 0);
    const totalsCost = windowed.agents.totals.reduce((sum, entry) => sum + entry.cost!, 0);
    expect(windowed.agents.totals).toEqual(all.agents.totals);
    expect([totalsCount, all.agents.rows.length]).toEqual([4, 4]);
    expect(totalsCost).toBeCloseTo(windowed.tree.header.cost!, 9);
    expect(windowed.agents.rows.filter((row) => row.wave === old)).toEqual([]);
    expect(windowed.tree.header.perTask).toMatchObject({ plans: 1, tasks: 1, time: 2 * 60_000 });
  });

  test("waves.list {origin}: an ended wave outside the window reads the same from its kept record, computed without one, as looked; one that cannot be computed is unknown", async () => {
    const repo = await registeredRepo();
    const origin = `session-kept-${caseSerial()}`;
    const store = `team/plan-${caseSerial()}`;
    const longAgo = new Date(Date.now() - 2 * RECENT_WAVES_MS).toISOString();
    const [old, broken] = [waveId(6, 1), waveId(6, 2)];
    for (const [id, tag] of [[old, "k/old"], [broken, "k/broken"]] as const) {
      await createWave({ id, repo, tag, plan: store, title: `feat: ${tag}`, request: "r", branch: `main-${tag}`, target: "main", base: "abc", origin, createdAt: longAgo, overrides: {} });
    }
    const coder = { ...fakeRecord(taskId(1), repo), wave: old, origin, createdAt: longAgo };
    await writeTask(coder);
    const usageEntry = { type: "usage", kind: "cache_warm", timestamp: TASK_ENTRY.timestamp, usage: { input: 5, output: 0, cost: { total: 0.25 } } };
    const doneEntry = { type: "custom", customType: "factory-state", timestamp: new Date(Date.parse(TASK_ENTRY.timestamp) + 60_000).toISOString(), data: { state: "done", round: 1, reason: "" } };
    writeSession(coder, [TASK_ENTRY, { type: "message", timestamp: TASK_ENTRY.timestamp, message: { role: "assistant", content: [], usage: { input: 10, output: 1, cost: { total: 0.5 } } } }, usageEntry, doneEntry]);
    await appendWaveEvent(old, { kind: "tasks", tasks: [{ key: "t", title: coder.title, request: "r", after: [], id: coder.id }] });
    await appendWaveEvent(old, { kind: "task", key: "t", taskId: coder.id, sessionId: coder.sessionId });
    await appendWaveEvent(old, { at: longAgo, kind: "stage", stage: "merged", reason: null });
    await appendWaveEvent(broken, { at: longAgo, kind: "stage", stage: "cancelled", reason: null });

    const list = async (params: object) => (await callAction("waves.list", { origin, ...params }, { cwd: repo })) as Listing;
    const oldRow = (listing: Listing) => {
      const { cost, count, time } = listing.tree.history[0]!.rows.find((row) => row.id.endsWith(old))!;
      return { cost, count, time };
    };
    const numbers = (listing: Listing) => ({ header: listing.tree.header, totals: listing.agents.totals, old: oldRow(listing) });
    const computed = await list({});
    await recordWaveKept(old);
    const kept = await list({});
    const looked = await list({ all: true });
    expect(numbers(kept)).toEqual(numbers(computed));
    expect(numbers(kept).old).toEqual(numbers(looked).old);
    expect(kept.tree.header.cost).toBe(0.75);
    expect(kept.agents.totals).toEqual(looked.agents.totals);

    // An orchestrator session that cannot be read: the wave without kept record cannot be computed.
    mkdirSync(join(orchestratorHome(broken).dir, `0_${orchestratorHome(broken).sessionId}.jsonl`), { recursive: true });
    await seedOrchestratorRecord(broken);
    const { tree } = await list({});
    expect(tree.unknown).toEqual([expect.objectContaining({ kind: "wave", id: broken })]);
    expect(tree.history[0]!.rows.map((row) => row.id)).toEqual([`history/wave:${old}`]);
  });

  test("waves.list {origin}: a wave folded from its kept log has a time on every row", async () => {
    const repo = await registeredRepo();
    const [recent, old] = [waveId(8, 1), waveId(8, 2)];
    const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
    const longAgo = new Date(Date.now() - 2 * RECENT_WAVES_MS).toISOString();
    await createWave({ id: recent, repo, tag: "m/recent", plan: null, title: "feat: recent", request: "r", branch: "main-m-recent", target: "main", base: "abc", origin: "session-a", createdAt: minutesAgo(3), overrides: {} });
    await createWave({ id: old, repo, tag: "m/old", plan: null, title: "feat: old", request: "r", branch: "main-m-old", target: "main", base: "abc", origin: "session-a", createdAt: longAgo, overrides: {} });
    const record = { ...fakeRecord(taskId(1), repo), wave: recent, origin: "session-a" };
    await writeTask(record);
    const twoMinutesLater = new Date(Date.parse(TASK_ENTRY.timestamp) + 2 * 60_000).toISOString();
    writeSession(record, [TASK_ENTRY, { type: "custom", customType: "factory-state", timestamp: twoMinutesLater, data: { state: "done", round: 1, reason: "" } }]);
    await appendWaveEvent(recent, { kind: "tasks", tasks: [{ key: "t", title: record.title, request: "r", after: [], id: record.id }] });
    await appendWaveEvent(recent, { kind: "task", key: "t", taskId: record.id, sessionId: record.sessionId });
    await appendWaveEvent(recent, { kind: "stage", stage: "merged", reason: null });
    await appendWaveEvent(old, { at: longAgo, kind: "stage", stage: "merged", reason: null });
    await appendWaveEvent(old, { at: longAgo, kind: "kept", runs: [], tasks: [], began: longAgo, ended: longAgo, table: EMPTY_TABLE });

    const { tree } = (await callAction("waves.list", { origin: "session-a" }, { cwd: repo })) as Listing;
    const allRows = (rows: TreeRow[]): TreeRow[] => rows.flatMap((row) => [row, ...allRows(row.rows)]);
    const times = allRows([...tree.now, ...tree.plans, ...tree.history]).flatMap((row) => (row.time === null ? [] : [row.time]));
    expect(times.length).toBeGreaterThan(1);
    expect(times.every(Number.isFinite)).toBe(true);
  });

  test("waves.get answers the wave's contracts and each task's request and files", async () => {
    const repo = await registeredRepo();
    const declare = async (n: number, contracts?: string[]) => {
      const id = `5b000000-${RUN}-4000-8000-00000000000${n}`;
      await createWave({ id, repo, tag: `g/w${n}`, plan: null, title: "feat: w", request: "r", branch: `main-g${n}`, target: "main", base: "abc", origin: null, createdAt: "2026-01-01T00:00:00.000Z", overrides: {}, ...(contracts ? { contracts } : {}) });
      return id;
    };
    const id = await declare(1, ["api"]);
    await appendWaveEvent(id, { kind: "tasks", tasks: [{ ...taskEntry("a"), files: ["src/a.ts", "docs/"] }, taskEntry("b")] });
    await appendWaveEvent(id, { kind: "update", key: "b", request: "do b again" });
    const { wave } = (await callAction("waves.get", { id })) as { wave: { contracts: string[]; tasks: { key: string; request: string; files?: string[] }[] } };
    expect(wave.contracts).toEqual(["api"]);
    expect(wave.tasks.find((task) => task.key === "a")).toMatchObject({ request: "do a", files: ["src/a.ts", "docs/"] });
    const b = wave.tasks.find((task) => task.key === "b")!;
    expect(b.request).toBe("do b again");
    expect("files" in b).toBe(false);
    const bare = (await callAction("waves.get", { id: await declare(2) })) as { wave: { contracts: string[] } };
    expect(bare.wave.contracts).toEqual([]);
  });
});
