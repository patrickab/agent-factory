/**
 * The tools of a wave's reviewer (`reviewer-tool.ts`): `feedback`, `notify_supervisor` and `start_fix` against a wave
 * written into the core fixture. None ends the review.
 */
import { basename, join } from "node:path";
import { existsSync, mkdirSync } from "node:fs";
import { brainstormStore, openBrainstorm } from "../brainstorm.ts";
import { PLANNER_BRAINSTORM_TOOL } from "../planner.ts";
import { FACTORY_TOOLS } from "../role-settings.ts";
import { memoryStoreRoot } from "../store.ts";
import { describe, expect, test } from "bun:test";
import { callAction, noticeInputs } from "../core.ts";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { DIFF_WATCH_ENV } from "../review.ts";
import type { DiffWatch } from "../records.ts";
import { REVIEWER_FIX_CAP } from "../wave-fixes.ts";
import { assignAgentValues, caseDir, makeRepo, useCoreFixture } from "../core-test-kit.ts";
import { readStore, writeFakeMemoryStore, writeStore } from "../fake-memory-store.ts";
import { pendingNotices } from "../notify.ts";
import { lockFile, unlockFile } from "../lock.ts";
import { waveLockPath } from "../wave-poke.ts";
import { appendWaveEvent, createWave, readWave, type WaveView } from "../waves.ts";
import defaultExtension, { FIX_TOOL, NOTIFY_TOOL, registerReviewerTools, type ReviewerIds } from "./reviewer-tool.ts";

useCoreFixture();

type Result = { isError?: boolean; terminate?: boolean; content: { text: string }[]; details: unknown };
type Execute = (id: string, params: unknown, signal: AbortSignal | undefined, onUpdate: undefined, ctx: ExtensionContext) => Promise<Result>;

function tools(ids: ReviewerIds): Map<string, { execute: Execute; parameters: { properties: Record<string, unknown> } }> {
  const registered = new Map();
  const pi = { registerTool: (tool: { name: string }) => registered.set(tool.name, tool) };
  registerReviewerTools(pi as unknown as ExtensionAPI, ids);
  return registered;
}

const ctx = { cwd: "/reviews", sessionManager: { getSessionId: () => "reviewer-session" } } as unknown as ExtensionContext;
const call = (tool: { execute: Execute } | undefined, params: unknown) => tool!.execute("call", params, undefined, undefined, ctx);

const ORIGIN = "supervisor-of-reviewer-test";

/** A wave declared by `ORIGIN` on a real repo, its runner's lock held as while its reviewer runs (no runner starts). */
async function heldWave(): Promise<{ id: string; release: () => Promise<void> }> {
  const id = crypto.randomUUID();
  const repo = makeRepo();
  await createWave({ id, repo, tag: "rt/w1", plan: null, title: "wave", request: "r", branch: "main-rt-w1", target: "main", base: "abc", origin: ORIGIN, createdAt: new Date().toISOString(), overrides: {} });
  await lockFile(waveLockPath(id), "held by the test");
  return { id, release: () => unlockFile(waveLockPath(id)) };
}

describe("reviewer tools", () => {
  test("a user's own pi gets only submit_verdict, a factory pi the wave reviewer's tools too", () => {
    const names = (values: Record<string, string> | null) => {
      const unassign = values ? assignAgentValues(values) : () => {};
      const registered: string[] = [];
      try {
        defaultExtension({ registerTool: (tool: { name: string }) => registered.push(tool.name), on: () => {} } as unknown as ExtensionAPI);
      } finally {
        unassign();
      }
      return registered;
    };
    expect(names(null)).toEqual(["submit_verdict"]);
    expect(names({ FACTORY_REVIEW_WAVE: crypto.randomUUID(), FACTORY_REVIEW_TASK: "t" })).toEqual(expect.arrayContaining(["read_diff", "submit_verdict", "scout", "feedback", NOTIFY_TOOL, FIX_TOOL]));
  });

  test("bash refuses a git command that changes the worktree, a branch or a remote, and lets reading pass", () => {
    const handlers = new Map<string, (event: unknown) => unknown>();
    defaultExtension({ registerTool: () => {}, on: (name: string, handler: (event: unknown) => unknown) => handlers.set(name, handler) } as unknown as ExtensionAPI);
    const refused = (command: string) => (handlers.get("tool_call")!({ toolName: "bash", input: { command } }) as { block?: boolean } | undefined)?.block === true;
    const table: [string, boolean][] = [
      ["git commit -m x", true],
      ["git -C . push", true],
      ["cd x && git reset --hard", true],
      ['bash -c "git stash"', true],
      ["git show HEAD:a", false],
      ["git log", false],
      ["git diff", false],
      ["git status", false],
      ["bun test a.test.ts", false],
    ];
    expect(table.map(([command]) => [command, refused(command)])).toEqual(table);
  });

  test("feedback in the fit pass (no task) is the wave's: stored with task null and listed by waves.get", async () => {
    mkdirSync(join(String(process.env.MEMORY_STORE_ROOT), "plan-rt"), { recursive: true });
    const id = crypto.randomUUID();
    await createWave({ id, repo: makeRepo(), tag: "rt/fb", plan: "plan-rt", title: "wave", request: "r", branch: "main-rt-fb", target: "main", base: "abc", origin: null, createdAt: new Date().toISOString(), overrides: {} });
    const feedback = tools({ wave: id, task: null, plan: "plan-rt" }).get("feedback")!;
    const result = await call(feedback, { kind: "context", what: "the fit pass read every task's diff again" });
    expect(result.isError).toBeUndefined();
    const { wave } = (await callAction("waves.get", { id })) as { wave: WaveView };
    expect(wave.feedback).toEqual([{ kind: "context", what: "the fit pass read every task's diff again", cost: null, suggestion: null, task: null, wave: id, role: "reviewer" }]);
  });

  /** The tools the extension registers under `env`, which is set only while `body` runs with them. */
  async function withExtension(env: Record<string, string>, body: (registered: Map<string, { execute: Execute }>) => Promise<void>): Promise<void> {
    const saved = { ...process.env };
    Object.assign(process.env, env);
    const unassign = assignAgentValues(env);
    try {
      const registered = new Map<string, { execute: Execute }>();
      defaultExtension({ registerTool: (tool: { name: string; execute: Execute }) => registered.set(tool.name, tool), on: () => {} } as unknown as ExtensionAPI);
      await body(registered);
    } finally {
      unassign();
      for (const key of Object.keys(env)) {
        if (saved[key] === undefined) delete process.env[key];
        else process.env[key] = saved[key];
      }
    }
  }

  test("the orchestrator's map_write adds a fact to the repository's map with the worktree's commit and refuses a path outside it", async () => {
    const bin = join(caseDir, "map-bin");
    const root = join(caseDir, "map-stores");
    writeFakeMemoryStore(bin);
    const repo = makeRepo();
    const mapStore = basename(repo);
    writeStore(root, mapStore, { memories: {}, docs: {}, dirs: ["map"] });
    const commit = (await Bun.$`git -C ${repo} rev-parse HEAD`.text()).trim();
    const storeEnv = { PATH: `${bin}:${process.env.PATH ?? ""}`, FAKE_STORE_ROOT: root };
    await withExtension({ ...storeEnv, FACTORY_ORCHESTRATOR_PLAN: "plan-map", FACTORY_ORCHESTRATOR_WAVE: crypto.randomUUID(), FACTORY_ORCHESTRATOR_WORKTREE: repo }, async (registered) => {
      const mapWrite = registered.get("map_write");
      const added = await call(mapWrite, { path: "map/waves/log", description: "who writes a wave", text: "only waves.ts writes it (src/waves.ts:1)" });
      expect(added.isError).toBeUndefined();
      expect(readStore(root, mapStore).memories["map/waves/log"]).toEqual([`only waves.ts writes it (src/waves.ts:1)\n(explored at ${commit})`]);
      expect((await call(mapWrite, { path: "../run/contract/core.md", description: "d", text: "t" })).isError).toBe(true);
    });
  });

  test("the planner gets the one list-only brainstorm tool only when the repository has a brainstorm", async () => {
    const repo = makeRepo();
    const { logs } = await openBrainstorm(repo);
    await logs.specification.add({ plan_name: "p", title: "brainstorm spec title", today: [], requirements: ["r"], constraints: [] }, "user");
    await withExtension({ FACTORY_PLANNER_PLAN: "plan-brainstorm", FACTORY_PLANNER_REPO: repo }, async (registered) => {
      expect([...registered.keys()].filter((name) => name === PLANNER_BRAINSTORM_TOOL || name.endsWith("_list"))).toEqual([PLANNER_BRAINSTORM_TOOL]);
      const brainstorm = registered.get(PLANNER_BRAINSTORM_TOOL);
      expect((await call(brainstorm, { record: "specification", op: "list" })).content[0].text).toContain("brainstorm spec title");
      expect((await call(brainstorm, { record: "specification", op: "add", data: { title: "x" } })).isError).toBe(true);
    });
    const bare = makeRepo(true, "bare");
    await withExtension({ FACTORY_PLANNER_PLAN: "plan-brainstorm", FACTORY_PLANNER_REPO: bare }, async (registered) => {
      expect(registered.has(PLANNER_BRAINSTORM_TOOL)).toBe(false);
    });
    expect(existsSync(join(memoryStoreRoot(), brainstormStore(bare)))).toBe(false);
  });

  /** Runs `body` with the orchestrator's tools of a new wave tagged `team/w@1` of the plan `plan-adv`, the store behind the fake `memory-store`. */
  async function withOrchestratedWave(body: (tools: Map<string, { execute: Execute }>, root: string, id: string) => Promise<void>): Promise<void> {
    const bin = join(caseDir, "adv-bin");
    const root = join(caseDir, "adv-stores");
    writeFakeMemoryStore(bin);
    writeStore(root, "plan-adv", { memories: {}, docs: {}, dirs: ["run"] });
    const id = crypto.randomUUID();
    await createWave({ id, repo: makeRepo(), tag: "team/w@1", plan: "plan-adv", title: "wave", request: "r", branch: "main-adv", target: "main", base: "abc", origin: null, createdAt: new Date().toISOString(), overrides: {} });
    const env = { PATH: `${bin}:${process.env.PATH ?? ""}`, FAKE_STORE_ROOT: root, FACTORY_ORCHESTRATOR_PLAN: "plan-adv", FACTORY_ORCHESTRATOR_WAVE: id, FACTORY_ORCHESTRATOR_WORKTREE: caseDir };
    const saved = { ...process.env };
    Object.assign(process.env, env);
    const unassign = assignAgentValues(env);
    try {
      const registered = new Map<string, { execute: Execute }>();
      defaultExtension({ registerTool: (tool: { name: string; execute: Execute }) => registered.set(tool.name, tool), on: () => {} } as unknown as ExtensionAPI);
      await body(registered, root, id);
    } finally {
      unassign();
      for (const key of Object.keys(env)) {
        if (saved[key] === undefined) delete process.env[key];
        else process.env[key] = saved[key];
      }
    }
  }

  const contractPaths = (root: string, name: string) => Object.keys(readStore(root, "plan-adv").memories).filter((path) => path.startsWith(`run/contract/${name}`));
  const waveContracts = async (id: string) => (await readWave(id)).fold.contracts;

  test("orchestration_done stores the decisions with their reasons in the wave's own contract before it ends the turn", async () => {
    await withOrchestratedWave(async (registered, root, id) => {
      const orchestrationDone = registered.get("orchestration_done");
      const invalid = [{ summary: "s" }, { summary: "s", decisions: [] }, { summary: "s", decisions: [{ decision: "d", reason: "" }] }];
      for (const params of invalid) {
        const result = (await call(orchestrationDone, params)) as { isError?: boolean; terminate?: boolean };
        expect([result.isError, result.terminate]).toEqual([true, undefined]);
      }
      expect(contractPaths(root, "wave-team-w-1")).toEqual([]);
      const decisions = [
        { decision: "parser owns tokens", reason: "one home per enum" },
        { decision: "no cache", reason: "files change often" },
      ];
      const done = (await call(orchestrationDone, { summary: "s", decisions })) as { isError?: boolean; terminate?: boolean };
      expect([done.isError, done.terminate]).toEqual([undefined, true]);
      const stored = readStore(root, "plan-adv").memories["run/contract/wave-team-w-1/decisions"]!;
      expect(stored).toHaveLength(1);
      for (const text of ["parser owns tokens", "one home per enum", "no cache", "files change often"]) expect(stored[0]).toContain(text);
      expect(await waveContracts(id)).toContain("wave-team-w-1");
      await call(orchestrationDone, { summary: "s", decisions: [decisions[0]] });
      expect(readStore(root, "plan-adv").memories["run/contract/wave-team-w-1/decisions"]).toHaveLength(2);
    });
  });

  test("the orchestrator's contract_write creates a document contract with write_doc, replaces it, refuses add on it, and creates a directory contract with add that the wave lists", async () => {
    await withOrchestratedWave(async (registered, root, id) => {
      const contractWrite = registered.get("contract_write");
      expect((await call(contractWrite, { name: "api-doc", op: { op: "write_doc", text: "first" } })).isError).toBeUndefined();
      expect(Object.keys(readStore(root, "plan-adv").docs)).toEqual(["run/contract/api-doc.md"]);
      expect((await call(contractWrite, { name: "api-doc", op: { op: "write_doc", text: "second" } })).isError).toBeUndefined();
      expect(readStore(root, "plan-adv").docs["run/contract/api-doc.md"]).toBe("second");
      expect((await call(contractWrite, { name: "api-doc.md", op: { op: "write_doc", text: "third" } })).isError).toBeUndefined();
      expect(Object.keys(readStore(root, "plan-adv").docs)).toEqual(["run/contract/api-doc.md"]);
      expect(readStore(root, "plan-adv").docs["run/contract/api-doc.md"]).toBe("third");
      expect((await call(contractWrite, { name: "api-doc", op: { op: "add", path: "x", description: "d", text: "t" } })).isError).toBe(true);
      const added = await call(contractWrite, { name: "shared", op: { op: "add", path: "shape", description: "the shape", text: "t" } });
      expect(added.isError).toBeUndefined();
      expect(contractPaths(root, "shared")).toEqual(["run/contract/shared/shape"]);
      expect(await waveContracts(id)).toContain("shared");
    });
  });

  test("the orchestrator's add_task calls of one block run in order: a task may wait for one added just before it", async () => {
    const { id, release } = await heldWave();
    const env = { FACTORY_ORCHESTRATOR_PLAN: "plan-order", FACTORY_ORCHESTRATOR_WAVE: id, FACTORY_ORCHESTRATOR_WORKTREE: caseDir };
    const saved = { ...process.env };
    Object.assign(process.env, env);
    const unassign = assignAgentValues(env);
    try {
      const registered = new Map<string, { execute: Execute }>();
      defaultExtension({ registerTool: (tool: { name: string; execute: Execute }) => registered.set(tool.name, tool), on: () => {} } as unknown as ExtensionAPI);
      const addTask = registered.get("add_task");
      const task = (key: string, after: string[]) => ({ key, title: `feat: ${key}`, change: "c", tests: {}, files: [`${key}.ts`], after });
      const results = await Promise.all([call(addTask, task("first", [])), call(addTask, task("second", ["first"]))]);
      expect(results.map((result) => result.isError)).toEqual([undefined, undefined]);
      expect((await readWave(id)).fold.tasks.map((added) => added.key)).toEqual(["first", "second"]);
    } finally {
      unassign();
      for (const key of Object.keys(env)) {
        if (saved[key] === undefined) delete process.env[key];
        else process.env[key] = saved[key];
      }
      await release();
    }
  });

  /** Waves of one repo and target, declared with `plans`, their runner locks held; the orchestrator's tools registered for the first. */
  async function orchestratorWorld(plans: (string | null)[]): Promise<{ ids: string[]; tools: Map<string, { execute: Execute }>; done: () => Promise<void> }> {
    const repo = makeRepo();
    const ids = plans.map(() => crypto.randomUUID());
    for (const [index, id] of ids.entries()) {
      const tag = `rt/a${index}`;
      await createWave({ id, repo, tag, plan: plans[index], title: "wave", request: "r", branch: `main-rt-a${index}`, target: "main", base: "abc", origin: ORIGIN, createdAt: new Date().toISOString(), overrides: {} });
      await lockFile(waveLockPath(id), "held by the test");
    }
    const env = { FACTORY_ORCHESTRATOR_PLAN: "plan-adv", FACTORY_ORCHESTRATOR_WAVE: ids[0], FACTORY_ORCHESTRATOR_WORKTREE: caseDir };
    const saved = { ...process.env };
    Object.assign(process.env, env);
    const unassign = assignAgentValues(env);
    const registered = new Map<string, { execute: Execute }>();
    defaultExtension({ registerTool: (tool: { name: string; execute: Execute }) => registered.set(tool.name, tool), on: () => {} } as unknown as ExtensionAPI);
    const done = async () => {
      unassign();
      for (const key of Object.keys(env)) {
        if (saved[key] === undefined) delete process.env[key];
        else process.env[key] = saved[key];
      }
      for (const id of ids) await unlockFile(waveLockPath(id));
    };
    return { ids, tools: registered, done };
  }

  test("the orchestrator's add_task records a task whose files an unordered open wave holds, and adds the others", async () => {
    const { ids: [wave, holder], tools: registered, done } = await orchestratorWorld(["plan-adv", "plan-adv"]);
    try {
      await appendWaveEvent(holder, { kind: "tasks", tasks: [{ key: "h", title: "feat: h", request: "r", after: [], files: ["src/x.ts"], id: crypto.randomUUID() }] });
      const addTask = registered.get("add_task");
      const held = await call(addTask, { key: "x", title: "feat: x", change: "c", tests: {}, files: ["src/x.ts"] });
      expect(held.isError).toBeUndefined();
      const afterHeld = await readWave(wave);
      expect(afterHeld.fold.tasks.map((task) => task.key)).toEqual([]);
      expect(afterHeld.events.at(-1)).toMatchObject({ kind: "held", key: "x", by: [holder] });
      expect(afterHeld.fold.heldBy).toEqual([holder]);
      expect((await call(addTask, { key: "y", title: "feat: y", change: "c", tests: {}, files: ["src/y.ts"] })).isError).toBeUndefined();
      const afterAdded = await readWave(wave);
      expect(afterAdded.fold.tasks.map((task) => task.key)).toEqual(["y"]);
      expect(afterAdded.events.filter((event) => event.kind === "held")).toHaveLength(1);
    } finally {
      await done();
    }
  });

  test("the orchestrator's add_task adds a structured task and refuses one with a request; change_task replaces only the given field", async () => {
    const { ids: [wave], tools: registered, done } = await orchestratorWorld(["plan-adv"]);
    try {
      const unitTest = { file: "src/a.test.ts", interface: "a()", given: "g", when: "w", then: "t" };
      const added = { key: "a", title: "feat: a", change: "CHANGE-A", files: ["src/a.ts"], tests: { unit: [unitTest] }, contracts: [{ name: "shared" }], facts: ["map/a"] };
      const addTask = registered.get("add_task");
      expect((await call(addTask, added)).isError).toBeUndefined();
      expect((await call(addTask, { key: "b", title: "feat: b", request: "r", files: ["src/b.ts"], tests: {} })).isError).toBe(true);
      const taskA = async () => (await readWave(wave)).fold.tasks.find((task) => task.key === "a") as Record<string, unknown> | undefined;
      expect(await taskA()).toMatchObject({ change: "CHANGE-A", tests: { unit: [unitTest], acceptance: [], integration: [] }, contracts: [{ name: "shared" }], facts: ["map/a"] });
      expect((await readWave(wave)).fold.tasks.map((task) => task.key)).toEqual(["a"]);

      const changeTask = registered.get("change_task");
      const newTests = { acceptance: [{ ...unitTest, file: "src/test_acceptance_a.test.ts" }] };
      expect((await call(changeTask, { key: "a", tests: newTests })).isError).toBeFalsy();
      expect(await taskA()).toMatchObject({ change: "CHANGE-A", tests: { ...newTests, unit: [], integration: [] } });
      const before = await taskA();
      expect((await call(changeTask, { key: "a" })).isError).toBe(true);
      expect(await taskA()).toEqual(before);
      expect((await call(changeTask, { key: "zz", change: "x" })).isError).toBe(true);
    } finally {
      await done();
    }
  });

  test("the orchestrator's order_wave queues a wave of its plan after other waves and refuses one of another plan or with a started task", async () => {
    const { ids: [wave, holder, sibling, foreign, started, tagged], tools: registered, done } = await orchestratorWorld(["plan-adv", "plan-adv", "plan-adv", "plan-other", "plan-adv", "plan-adv"]);
    try {
      await appendWaveEvent(started, { kind: "tasks", tasks: [{ key: "s", title: "feat: s", request: "r", after: [], files: ["src/s.ts"], id: crypto.randomUUID() }] });
      const taskId = crypto.randomUUID();
      await appendWaveEvent(started, { kind: "task", key: "s", taskId, sessionId: `session-${taskId}` });
      const orderWave = registered.get("order_wave");
      const table: [Record<string, unknown>, string, boolean][] = [
        [{ after: ["rt/a1"], why: "REASON-1" }, wave, true],
        [{ wave: sibling.slice(0, 8), after: ["rt/a1"], why: "REASON-2" }, sibling, true],
        [{ wave: "rt/a5", after: ["rt/a1"], why: "REASON-TAG" }, tagged, true],
        [{ wave: foreign, after: ["rt/a1"], why: "REASON-3" }, foreign, false],
        [{ wave: started, after: ["rt/a1"], why: "REASON-4" }, started, false],
      ];
      for (const [params, id, isQueued] of table) {
        const before = (await readWave(id)).events.length;
        const result = await call(orderWave, params);
        const { fold, events } = await readWave(id);
        expect([id, result.isError === true]).toEqual([id, !isQueued]);
        if (!isQueued) {
          expect(events).toHaveLength(before);
          continue;
        }
        expect([fold.stage, fold.after]).toEqual(["queued", [holder]]);
        expect(events.at(-1)).toMatchObject({ kind: "update", why: params.why });
      }
    } finally {
      await done();
    }
  });

  test("a factory pi is offered every tool its extension registers by some role", () => {
    const env = { FACTORY_ORCHESTRATOR_PLAN: "plan-adv", FACTORY_ORCHESTRATOR_WAVE: crypto.randomUUID(), FACTORY_ORCHESTRATOR_WORKTREE: caseDir };
    const saved = { ...process.env };
    Object.assign(process.env, env);
    const unassign = assignAgentValues(env);
    const registered: string[] = [];
    try {
      defaultExtension({ registerTool: (tool: { name: string }) => registered.push(tool.name), on: () => {} } as unknown as ExtensionAPI);
    } finally {
      unassign();
      for (const key of Object.keys(env)) {
        if (saved[key] === undefined) delete process.env[key];
        else process.env[key] = saved[key];
      }
    }
    expect(registered.filter((name) => !FACTORY_TOOLS.has(name))).toEqual([]);
  });

  test("notify_supervisor sends one quiet notice to the wave's origin and the review goes on", async () => {
    const { id, release } = await heldWave();
    try {
      const notify = tools({ wave: id, task: "4ae7325b-task", plan: null }).get(NOTIFY_TOOL)!;
      const result = await call(notify, { text: "contract api lacks the error case" });
      expect([result.isError, result.terminate]).toEqual([undefined, undefined]);
      const { tasks, waves } = await noticeInputs(ORIGIN);
      // Only the note: the wave's other notice (interrupted: no runner drives it in this test) is not the reviewer's.
      const notices = pendingNotices(tasks, waves).filter((notice) => notice.key.includes(":note:"));
      expect(notices.map((notice) => [notice.origin, notice.card.tone])).toEqual([[ORIGIN, "quiet"]]);
      expect((await call(notify, { text: " " })).isError).toBe(true);
    } finally {
      await release();
    }
  });

  test("start_fix adds fix: tasks to the wave, the fourth is refused with the hint to notify the supervisor", async () => {
    const { id, release } = await heldWave();
    try {
      const fix = tools({ wave: id, task: null, plan: null }).get(FIX_TOOL)!;
      for (let n = 1; n <= REVIEWER_FIX_CAP; n++) {
        const result = await call(fix, { title: `repair ${n}`, request: `do ${n}` });
        expect([result.isError, result.terminate, result.details]).toEqual([undefined, undefined, { key: `fix-${n}` }]);
      }
      const refused = await call(fix, { title: "one more", request: "do 4" });
      expect(refused.isError).toBe(true);
      const { fold } = await readWave(id);
      expect(fold.fixes).toBe(REVIEWER_FIX_CAP);
      expect(fold.tasks.map((task) => task.key)).toEqual(["fix-1", "fix-2", "fix-3"]);
      // Each started fix reaches the supervisor as information.
      const { tasks, waves } = await noticeInputs(ORIGIN);
      const notices = pendingNotices(tasks, waves);
      expect(notices.filter((notice) => notice.key.includes(":fix:")).map((notice) => notice.card.tone)).toEqual(["quiet", "quiet", "quiet"]);
    } finally {
      await release();
    }
  });
});

describe("turn diff of a role child", () => {
  type TurnStart = (event: unknown, context: unknown) => Promise<{ message?: { display: boolean; content: string; details: { logs: Record<string, unknown>; card: unknown } } } | undefined>;

  /** The before_agent_start handler the extension registers under `watch`, and the branch its turns read. */
  function turnStart(watch: DiffWatch): { start: () => ReturnType<TurnStart>; branch: unknown[] } {
    const handlers = new Map<string, TurnStart>();
    defaultExtension({ registerTool: () => {}, on: (name: string, handler: TurnStart) => handlers.set(name, handler) } as unknown as ExtensionAPI);
    const branch: unknown[] = [];
    const context = { sessionManager: { getBranch: () => branch } };
    const start = async () => {
      const unassign = assignAgentValues({ [DIFF_WATCH_ENV]: JSON.stringify(watch) });
      try {
        return await handlers.get("before_agent_start")!({ messageType: "user" }, context);
      } finally {
        unassign();
      }
    };
    return { start, branch };
  }

  test("each user turn gets the decisions added since the last diff on its branch, none when nothing changed", async () => {
    const repo = makeRepo();
    const { logs } = await openBrainstorm(repo);
    await logs.decision.add({ title: "first", text: "" }, "user");
    await logs.decision.add({ title: "second", text: "" }, "user");
    const { start, branch } = turnStart({ repo, diffs: [{ log: "decision", schema: "planner" }], seen: {} });

    const first = (await start())!.message!;
    expect(first.display).toBe(true);
    expect(first.details.logs.decision).toEqual({ from_seq: 0, to_seq: 2 });
    expect(first.details.card).toMatchObject({ kind: "brainstorm" });
    branch.push({ type: "custom_message", ...first });
    expect(await start()).toBeUndefined();

    const third = await logs.decision.add({ title: "third", text: "" }, "user");
    const next = (await start())!.message!;
    expect(next.details.logs.decision).toEqual({ from_seq: 2, to_seq: 3 });
    expect(next.content).toContain(third.id);
  });

  test("a decision log rendered at build gives no diff on the first turn", async () => {
    const repo = makeRepo();
    const { logs } = await openBrainstorm(repo);
    const decision = await logs.decision.add({ title: "only", text: "" }, "user");
    const { start } = turnStart({ repo, diffs: [{ log: "decision", schema: "planner" }], seen: { decision: decision.seq } });
    expect(await start()).toBeUndefined();
  });
});
