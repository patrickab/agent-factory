import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { callAction, type TaskView } from "../core.ts";
import { caseDir, fakeRecord, git, ID_1, ID_2, makeRepo, noted, until, useCoreFixture, writeSession } from "../task/core-test-kit.ts";
import { scoutTier, sendScout, waitForScout } from "./scouts.ts";
import { cancelScout, cancelScouts, planScouts, readScout, recordScoutState, scoutDir, scoutDirs, scoutLockPath, scoutView, writeScoutDeclaration, type ScoutDeclaration, type ScoutView } from "./scouts.ts";
import type { AgentLaunch, Tier } from "../answers.ts";
import { FactoryError } from "../base/util.ts";
import { readPage } from "repo-map";
import { acquireSlot, type SlotLease, type SlotOwner } from "../pool/pi-slots.ts";
import { createWave } from "../wave/wave-store.ts";
import { PROMPT_SCOUT } from "./prompts.ts";
import { recordAgentLaunch, type AgentCaller } from "./agent-runs.ts";
import { SCOUTS } from "../actions/actions-scouts.ts";
import { signalRunner } from "../base/spawn.ts";
import { writeTask } from "../task/tasks.ts";

// Registered before the fixture's hooks, so it runs while the case's agent dir is still set: every scout of the case ends.
afterEach(async () => {
  for (const dir of await scoutDirs()) await cancelScout(dir);
});
useCoreFixture();

/** The map's store of `makeRepo()`. */
const MAP_STORE = "repo";
const PLAN = "repo/one";
const OTHER_PLAN = "repo/two";
const WRITES = ["src"];
const storeRoot = () => join(caseDir, "stores");

const scoutPlan = (plan: object) => (process.env.FAKE_SCOUT = JSON.stringify(plan));

/** A pi-slot of `repo` at its HEAD, leased by `owner` for this test process. */
async function leaseSlot(repo: string, owner: SlotOwner): Promise<SlotLease> {
  const lease = await acquireSlot({ repo, checkout: { commit: git(repo, "rev-parse", "HEAD") }, owner, stop: () => false });
  if (lease === null) throw new Error("the pi-slot was not leased");
  return lease;
}

async function scouts(): Promise<ScoutView[]> {
  return Promise.all((await scoutDirs()).map((dir) => scoutView(dir)));
}

beforeEach(() => {
  Object.assign(process.env, { MEMORY_STORE_ROOT: storeRoot() });
});

describe("scouts.start", () => {
  test("a waited scout returns its report, run on the small model with the read tools and the scout's map tools only", async () => {
    const repo = makeRepo();
    await callAction("repos.add", { repo });
    await callAction("settings.set", { repo, settings: { models: { small: "a/b" } } });
    const result = (await callAction("scouts.start", { concern: "how a.txt is made", questions: ["who writes it?"], writes: ["src"], wait: true }, { cwd: repo, origin: "session-1" })) as {
      scout: ScoutView;
      timedOut: boolean;
    };
    expect(result.timedOut).toBe(false);
    expect(result.scout).toMatchObject({ state: "done", caller: { kind: "session", id: "session-1" }, concern: "how a.txt is made", questions: ["who writes it?"], mapStore: MAP_STORE, agent: { tier: "small", model: "a/b", thinking: null } });
    expect(result.scout.report).toContain("KEY FACTS\n- a.txt:1 holds a");
  });

  test("a mini scout gets its concern and questions in the first message, not behind the map, and its usage is recorded", async () => {
    const repo = makeRepo();
    await callAction("repos.add", { repo });
    await callAction("settings.set", { repo, settings: { models: { mini: "a/b" } } });
    const result = (await callAction("scouts.start", { concern: "why the cache misses", questions: ["how big is the map?"], tier: "mini", writes: ["src"], wait: true }, { cwd: repo, origin: "session-1" })) as { scout: ScoutView };
    expect(result.scout).toMatchObject({ state: "done", agent: { tier: "mini", model: "a/b" } });
    expect(result.scout.usage?.cost).toBeGreaterThan(0);
    const [message] = noted<string>("prompt");
    expect(message).toContain("why the cache misses");
    expect(message).toContain("1. how big is the map?");
  });

  test("the scout's first prompt holds its role text, then its concern, then its questions", async () => {
    const repo = makeRepo();
    await callAction("repos.add", { repo });
    await callAction("scouts.start", { concern: "CONCERN-X", questions: ["QUESTION-Y"], writes: ["src"], wait: true }, { cwd: repo, origin: "session-1" });
    const [prompt] = noted<string>("prompt");
    const roleAt = prompt.indexOf(PROMPT_SCOUT.slice(0, 40));
    expect(roleAt).toBeGreaterThanOrEqual(0);
    expect(prompt.indexOf("CONCERN-X")).toBeGreaterThan(roleAt);
    expect(prompt.indexOf("QUESTION-Y")).toBeGreaterThan(prompt.indexOf("CONCERN-X"));
  });

  test("the scout's view records the tier picked and the model it resolved to", async () => {
    const repo = makeRepo();
    await callAction("repos.add", { repo });
    await callAction("settings.set", { repo, settings: { models: { mini: "c/d" } } });
    const waveId = ID_1;
    await createWave({ id: waveId, repo, tag: "factory/w1", plan: null, title: "feat: w", request: "r", branch: "main-factory-w1", target: "main", base: git(repo, "rev-parse", "main"), origin: null, createdAt: "2026-01-01T00:00:00.000Z", overrides: { roles: { scout: "big" }, models: { big: "a/b" } } });
    const cases: [string, Record<string, unknown>, string | undefined, AgentLaunch][] = [
      ["the supervisor asks for mini", { tier: "mini" }, undefined, { tier: "mini", model: "c/d", thinking: null }],
      ["a wave's orchestrator asks for none: the overrides' scout tier", {}, waveId, { tier: "big", model: "a/b", thinking: null }],
    ];
    for (const [, extra, orchestratedWave, expected] of cases) {
      const lease = orchestratedWave === undefined ? undefined : await leaseSlot(repo, { kind: "wave", id: orchestratedWave });
      try {
        const cwd = lease?.slot.dir ?? repo;
        const result = (await callAction("scouts.start", { concern: `c ${expected.tier}`, questions: [], writes: ["src"], wait: true, ...extra }, { cwd, origin: "session-1" })) as { scout: ScoutView };
        expect(result.scout.agent).toEqual(expected);
      } finally {
        await lease?.release();
      }
    }
  });

  test("a scout stores the length it is given, normal by default; an unknown length is refused", async () => {
    const repo = makeRepo();
    const start = (concern: string, extra: Record<string, unknown>) => callAction("scouts.start", { concern, wait: true, ...extra }, { cwd: repo, origin: "session-1" }) as Promise<{ scout: ScoutView }>;
    expect((await start("a", {})).scout.length).toBe("normal");
    expect((await start("b", { length: "brief" })).scout.length).toBe("brief");
    expect((await start("c", { length: "full" })).scout.length).toBe("full");
    await expect(start("d", { length: "huge" })).rejects.toMatchObject({ code: "invalid" });
  });

  test("only the supervisor picks a scout's tier, mini or small; a factory agent's scout runs on the scout role's", () => {
    const cases: [AgentCaller["kind"], unknown, Tier | undefined | null][] = [
      ["session", undefined, undefined],
      ["session", "mini", "mini"],
      ["session", "small", "small"],
      ["session", "big", null],
      ["task", undefined, undefined],
      ["task", "mini", null],
      ["wave", "mini", null],
      ["plan", "small", null],
    ];
    for (const [caller, tier, picked] of cases) {
      if (picked === null) expect(() => scoutTier(caller, tier)).toThrow(FactoryError);
      else expect(scoutTier(caller, tier)).toBe(picked);
    }
  });

  test("a scout writes only the overviews of its writes, as itself, at its HEAD", async () => {
    const repo = makeRepo();
    scoutPlan({ writes: [{ directory: ".", text: "ROOT-OVERVIEW" }, { directory: "src", text: "SRC-OVERVIEW" }] });
    const { scout } = (await callAction("scouts.start", { concern: "a", writes: ["./"], wait: true }, { cwd: repo, origin: "s" })) as { scout: ScoutView };
    const page = await readPage(repo, "", { store: MAP_STORE });
    expect(page.overview).toMatchObject({ text: "ROOT-OVERVIEW", author: { role: "scout", id: scout.id }, stale: [] });
    expect(scout.writes).toEqual([""]);
    expect(scout.written).toEqual([""]);
  });

  test("a scout sees its caller's folder with uncommitted and new files, and leaves that folder and the repository as they were", async () => {
    const repo = makeRepo();
    writeFileSync(join(repo, "staged.txt"), "staged\n");
    git(repo, "add", "staged.txt");
    writeFileSync(join(repo, "a.txt"), "a changed\n");
    writeFileSync(join(repo, "new.txt"), "new\n");
    const callerState = () => ({ head: git(repo, "rev-parse", "HEAD"), branch: git(repo, "branch", "--show-current"), status: git(repo, "status", "--porcelain"), staged: git(repo, "diff", "--cached") });
    const before = callerState();
    scoutPlan({ read: ["a.txt", "new.txt"] });
    const { scout } = (await callAction("scouts.start", { concern: "a", writes: WRITES, wait: true }, { cwd: repo, origin: "s" })) as { scout: ScoutView };
    expect(scout.report).toContain("read a.txt: a changed\n");
    expect(scout.report).toContain("read new.txt: new\n");
    const [dir] = await scoutDirs();
    expect((await readScout(dir)).declaration.commit).toBe(before.head);
    expect(callerState()).toEqual(before);
    await until(() => git(repo, "for-each-ref", "refs/factory/scouts") === "");
  });

  test("a fifth scout of a caller queues until one of the four ends", async () => {
    const repo = makeRepo();
    scoutPlan({ hold: true });
    for (let n = 0; n < 5; n += 1) await callAction("scouts.start", { concern: `c${n}`, writes: WRITES }, { cwd: repo, origin: "s" });
    await until(async () => (await scouts()).filter((scout) => scout.state === "running").length === 4);
    // Another caller's scout does not wait for this one's: it runs while the fifth of "s", started before it, queues.
    await callAction("scouts.start", { concern: "other", writes: WRITES }, { cwd: repo, origin: "t" });
    await until(async () => (await scouts()).find((scout) => scout.concern === "other")?.state === "running");
    const all = (await scouts()).filter((scout) => scout.concern !== "other");
    expect(all.map((scout) => scout.state).sort()).toEqual(["queued", "running", "running", "running", "running"]);
    const running = all.find((scout) => scout.state === "running") as ScoutView;
    const dir = (await scoutDirs({ kind: "session", id: "s" })).find((path) => path.endsWith(running.id)) as string;
    await cancelScout(dir);
    const queued = all.find((scout) => scout.state === "queued") as ScoutView;
    await until(async () => ((await callAction("scouts.get", { id: queued.id })) as { scout: ScoutView }).scout.state === "running");
  });

});

describe("scouting cost", () => {
  test("a killed scout's cost stays in its task's sum, and cancelling the task's scouts ends them", async () => {
    const repo = makeRepo();
    const record = { ...fakeRecord(ID_1, repo), plan: PLAN };
    await writeTask(record);
    const folder = (await leaseSlot(repo, { kind: "task", id: record.id })).slot.dir;
    writeSession(record, [{ type: "message", message: { role: "assistant", content: [], usage: { input: 1, output: 1, cost: { total: 1 } } } }]);
    scoutPlan({ hold: true, cost: 0.5 });
    const { scout } = (await callAction("scouts.start", { concern: "a", writes: WRITES }, { cwd: folder })) as { scout: ScoutView };
    expect(scout.caller).toEqual({ kind: "task", id: ID_1 });
    expect(scout).toMatchObject({ mapStore: MAP_STORE, plan: PLAN });
    const [dir] = await scoutDirs({ kind: "task", id: ID_1 });
    await until(async () => ((await scoutView(dir)).usage?.cost ?? 0) > 0);
    signalRunner(Number(readFileSync(scoutLockPath(dir), "utf8").split(" ")[0]), "SIGKILL");
    await until(async () => ((await callAction("scouts.get", { id: scout.id })) as { scout: ScoutView }).scout.interrupted);
    const task = (await callAction("tasks.get", { id: ID_1 })) as TaskView;
    expect(task.usage?.cost).toBe(1.5);

    const second = ((await callAction("scouts.start", { concern: "b", writes: WRITES }, { cwd: folder })) as { scout: ScoutView }).scout;
    await until(async () => ((await callAction("scouts.get", { id: second.id })) as { scout: ScoutView }).scout.state === "running");
    await cancelScouts({ kind: "task", id: ID_1 });
    const cancelled = ((await callAction("scouts.get", { id: second.id })) as { scout: ScoutView }).scout;
    expect(cancelled).toMatchObject({ state: "cancelled", running: false });
  });
});

type StartAnswer = { scout: ScoutView; timedOut: boolean; joined: boolean };

/** A task of each plan, each in a pi-slot of one repository: the slots' folders. */
async function tasksOfPlans(repo: string, plans: string[]): Promise<string[]> {
  const folders: string[] = [];
  for (const [index, plan] of plans.entries()) {
    const record = { ...fakeRecord([ID_1, ID_2][index], repo), plan };
    await writeTask(record);
    folders.push((await leaseSlot(repo, { kind: "task", id: record.id })).slot.dir);
  }
  return folders;
}

const start = async (params: object, cwd: string, origin?: string) => (await callAction("scouts.start", params, { cwd, origin })) as StartAnswer;
const dirOf = async (id: string) => (await scoutDirs()).find((dir) => dir.endsWith(id)) as string;

describe("shared scouts of a repository", () => {
  test("a running scout's concern is joined by every caller of its repository, not by another repository's", async () => {
    const repo = makeRepo();
    const [first, second] = await tasksOfPlans(repo, [PLAN, OTHER_PLAN]);
    scoutPlan({ hold: true });
    const own = await start({ concern: "How  the map\nis written", questions: ["where?"], writes: ["src"] }, first);
    expect(own.joined).toBe(false);
    await until(async () => (await scoutView(await dirOf(own.scout.id))).state === "running");

    const joined = await start({ concern: "how the map is written", questions: ["when?"], writes: ["map/a/c"] }, second);
    expect(joined).toMatchObject({ joined: true, scout: { id: own.scout.id, caller: { kind: "task", id: ID_1 }, questions: ["where?"], writes: ["src"] } });
    const session = await start({ concern: "how the map is written", writes: WRITES }, repo, "session-1");
    expect(session).toMatchObject({ joined: true, scout: { id: own.scout.id } });
    expect(await scoutDirs()).toHaveLength(1);

    const elsewhere = await start({ concern: "how the map is written", writes: WRITES }, makeRepo(true, "other"), "session-1");
    expect(elsewhere.joined).toBe(false);
    expect(elsewhere.scout.mapStore).toBe("other");
  });

  test("planScouts lists the plan's scouts oldest first, with their state and report", async () => {
    const repo = makeRepo();
    const [first, second] = await tasksOfPlans(repo, [PLAN, OTHER_PLAN]);
    const reported = await start({ concern: "a", questions: ["q1"], writes: WRITES, wait: true }, first);
    scoutPlan({ hold: true });
    const held = await start({ concern: "b", questions: ["q2"], writes: WRITES }, first);
    await until(async () => (await scoutView(await dirOf(held.scout.id))).state === "running");
    await start({ concern: "c", writes: WRITES }, second);
    await start({ concern: "d", writes: WRITES }, repo, "session-1");

    const listed = await planScouts(PLAN);
    expect(listed).toMatchObject([
      { id: reported.scout.id, caller: { kind: "task", id: ID_1 }, concern: "a", questions: ["q1"], state: "done" },
      { id: held.scout.id, caller: { kind: "task", id: ID_1 }, concern: "b", questions: ["q2"], state: "running", reportPath: null },
    ]);
    expect(listed[0].reportPath).not.toBeNull();
  });

  test("scouts.start with cwd inside a leased pi-slot is a scout of the slot's owner", async () => {
    const repo = makeRepo();
    await writeTask({ ...fakeRecord(ID_2, repo), plan: PLAN, wave: "W2" });
    const owners: SlotOwner[] = [{ kind: "wave", id: ID_1 }, { kind: "plan", id: OTHER_PLAN }, { kind: "task", id: ID_2 }];
    const leases: SlotLease[] = [];
    try {
      for (const owner of owners) leases.push(await leaseSlot(repo, owner));
      const callers = [];
      for (const [index, lease] of leases.entries()) {
        const cwd = index === 0 ? join(lease.slot.dir, "sub") : lease.slot.dir;
        mkdirSync(cwd, { recursive: true });
        const { scout } = (await callAction("scouts.start", { concern: `owner ${index}`, writes: WRITES }, { cwd, origin: "session-1" })) as { scout: ScoutView };
        callers.push({ caller: scout.caller, plan: scout.plan });
      }
      expect(callers).toEqual([
        { caller: { kind: "wave", id: ID_1 }, plan: null },
        { caller: { kind: "plan", id: OTHER_PLAN }, plan: OTHER_PLAN },
        { caller: { kind: "task", id: ID_2 }, plan: PLAN },
      ]);
    } finally {
      for (const lease of leases) await lease.release();
    }
  });

  test("sendScout and waitForScout run a scout for a caller inside the factory", async () => {
    const repo = makeRepo();
    const caller = { kind: "plan" as const, id: PLAN };
    const sent = await sendScout({ caller, plan: PLAN, wave: null, dir: repo, concern: "a", questions: [], writes: ["src"] });
    const { scout, timedOut } = await waitForScout(sent.dir);
    expect(timedOut).toBe(false);
    expect(scout).toMatchObject({ state: "done", caller, plan: PLAN, writes: ["src"], mapStore: MAP_STORE });
  });
});

describe("scout records", () => {
  const declaration = (changes: Partial<ScoutDeclaration>): ScoutDeclaration => ({
    id: crypto.randomUUID(),
    caller: { kind: "session", id: null },
    repo: "/r",
    cwd: "/r/w",
    concern: "how a works",
    questions: [],
    mapStore: "map",
    plan: null,
    writes: ["src"],
    length: "normal",
    commit: "c",
    agent: { tier: "small", model: "a/b", thinking: null },
    createdAt: "2026-01-01T00:00:00.000Z",
    ...changes,
  });

  test.each([
    ["nulls", declaration({})],
    ["set values", declaration({ caller: { kind: "plan", id: "repo/one" }, plan: "repo/one", agent: { tier: "big", model: "p/m", thinking: null }, questions: ["why?", "how?"], writes: ["src", "src/pi"] })],
  ])("a declaration with %s reads back the same, queued", async (_name, written) => {
    const dir = scoutDir(written.caller, written.id);
    await writeScoutDeclaration(dir, written);
    const { declaration: read, fold } = await readScout(dir);
    expect(read).toEqual(written);
    expect(fold.state).toBe("queued");
  });

  test("a question's newline is collapsed to one space", async () => {
    const written = declaration({ questions: ["first\nsecond", "third"] });
    const dir = scoutDir(written.caller, written.id);
    await writeScoutDeclaration(dir, written);
    expect((await readScout(dir)).declaration.questions).toEqual(["first second", "third"]);
  });

  test("a runner's late done keeps a cancel, its usage is recorded", async () => {
    const written = declaration({});
    const dir = scoutDir(written.caller, written.id);
    await writeScoutDeclaration(dir, written);
    await recordScoutState(dir, "running");
    const { runningSince } = await scoutView(dir);
    await recordScoutState(dir, "cancelled");
    const { endedAt } = await scoutView(dir);
    await recordScoutState(dir, "done");
    const call = { type: "message", message: { role: "assistant", content: [], usage: { input: 3, output: 2, cacheRead: 1, cacheWrite: 0, cost: { total: 0.5 } } } };
    mkdirSync(join(dir, "session"), { recursive: true });
    writeFileSync(join(dir, "session", "0_scout.jsonl"), `${JSON.stringify(call)}\n`);
    await recordAgentLaunch({ handle: `scout:${written.id}`, role: "scout", caller: written.caller, session: { dir: join(dir, "session"), id: "scout" }, at: written.createdAt });

    const view = await scoutView(dir);
    expect(view.state).toBe("cancelled");
    expect(endedAt).not.toBeNull();
    expect([view.endedAt, view.runningSince]).toEqual([endedAt, runningSince]);
    expect(runningSince).not.toBeNull();
    expect(view.usage).toEqual({ input: 3, output: 2, cacheRead: 1, cacheWrite: 0, cost: 0.5 });
  });

  test("the supervisor's notice carries RESULT and ANSWERS as text and names the report file for the rest", async () => {
    const written = declaration({ caller: { kind: "session", id: "session-1" } });
    const dir = scoutDir(written.caller, written.id);
    await writeScoutDeclaration(dir, written);
    writeFileSync(join(dir, "report.md"), "RESULT\nTHE-RESULT\n\nANSWERS\n1. THE-ANSWER\n\nMISSING\n1. THE-GAP\n\nKEY FACTS\n- THE-FACT\n");
    await recordScoutState(dir, "done");
    const [notice] = SCOUTS.notices!([await scoutView(dir)]);
    expect(notice.text).toContain("THE-RESULT");
    expect(notice.text).toContain("THE-ANSWER");
    expect(notice.text).not.toContain("THE-GAP");
    expect(notice.text).not.toContain("THE-FACT");
    expect(JSON.stringify(notice.card)).toContain(join(dir, "report.md"));
  });
});
