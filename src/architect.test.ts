/** The architect's turn (`architect.ts`) and its tools in the role child's extension, over the fixture of `core-test-kit.ts`. */
import { describe, expect } from "bun:test";
import { mkdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { callAction } from "./core.ts";
import { assignAgentValues, caseDir, caseTests, git, makeRepo, noted, restoreEnv, until, useCoreFixture } from "./core-test-kit.ts";
import { lookPiSlots } from "./pi-slots.ts";
import { architectDir, architectWaveContracts, readArchitectLog, runArchitect, type ArchitectEvent } from "./architect.ts";
import { readExecutionPlan, writeExecutionPlan } from "./execution-plan.ts";
import { readStore, writeFakeMemoryStore, writeStore } from "./fake-memory-store.ts";
import { readPlan } from "./feature-plans.ts";
import { lockFile, lockHeld, unlockFile } from "./lock.ts";
import { plannerDir, plannerLockPath } from "./planner.ts";
import { loadSettings, resolveSettings } from "./settings.ts";
import defaultExtension from "./pi/reviewer-tool.ts";

useCoreFixture();
const test = caseTests();

type Plan = { repo: string; store: string };
type Execute = (id: string, params: unknown) => Promise<{ isError?: boolean; terminate?: boolean; details?: unknown }>;

const storeRoot = () => join(caseDir, "stores");
const READING_FILE = "map/area/topic";
const entry = (tag: string) => ({ tag, title: `feat: Wave ${tag}`, goals: ["a"], scope: `scope of ${tag}`, after: [], reading: [READING_FILE], tasks: [], orchestrated: true });
const DONE = {
  decisions: [{ decision: "m1/a owns the api", reason: "it builds the server" }],
  waves: [
    { tag: "m1/a", provides: ["api"], consumes: [] },
    { tag: "m1/b", provides: [], consumes: ["api"] },
  ],
};

/** A started plan with goal `a`, an execution plan of m1/a and m1/b reading `map/area/topic`, and contract `core`. */
async function plannedPlan(): Promise<Plan> {
  writeFakeMemoryStore(join(caseDir, "bin"));
  mkdirSync(storeRoot(), { recursive: true });
  Object.assign(process.env, { PATH: `${join(caseDir, "bin")}:${process.env.PATH}`, FAKE_STORE_ROOT: storeRoot() });
  const repo = makeRepo(true, "repo");
  await callAction("repos.add", {}, { cwd: repo });
  const { store } = (await callAction("plans.start", { name: `plan-${crypto.randomUUID()}` }, { cwd: repo })) as { store: string };
  // Held so that writing the plan file starts no planner turn.
  const lock = plannerLockPath(plannerDir(store));
  mkdirSync(plannerDir(store), { recursive: true });
  await lockFile(lock, "held by the test");
  try {
    await callAction("plans.write", { plan: store, goals: [{ id: "a", title: "Goal a", requirements: ["REQ-A"] }] }, { cwd: repo });
    await writeExecutionPlan(store, [entry("m1/a"), entry("m1/b")], "supervisor", false);
  } finally {
    await unlockFile(lock);
  }
  const mapStore = basename(repo);
  const mapData = readStore(storeRoot(), mapStore);
  writeStore(storeRoot(), mapStore, { ...mapData, dirs: ["map"], memories: { ...mapData.memories, [READING_FILE]: [`The topic fact\n(explored at ${git(repo, "rev-parse", "HEAD")})`] } });
  const planData = readStore(storeRoot(), store);
  writeStore(storeRoot(), store, { ...planData, memories: { ...planData.memories, "run/contract/core/rules": ["core rules hold"] } });
  return { repo, store };
}

async function architect(plan: Plan): Promise<string | null> {
  const record = (await readPlan(plan.store))!;
  return runArchitect({ store: plan.store, repo: plan.repo, branch: record.branch, planDocument: "THE PLAN DOCUMENT", origin: null }, () => {});
}

const ends = async (plan: Plan) => (await readArchitectLog(plan.store)).filter((event) => event.kind === "end");

describe("architect_done", () => {
  test("refuses an incomplete or unknown call without ending the turn and ends it with a valid one", async () => {
    const plan = await plannedPlan();
    const savedEnv = { ...process.env };
    const unassign = assignAgentValues({ FACTORY_ARCHITECT_PLAN: plan.store, FACTORY_AGENT_ROLE: "architect" });
    try {
    const tools = new Map<string, { execute: Execute }>();
    defaultExtension({ registerTool: (tool: { name: string; execute: Execute }) => tools.set(tool.name, tool), on: () => {} } as unknown as ExtensionAPI);
    const done = tools.get("architect_done")!;
    const wave = { tag: "m1/a", provides: ["core"], consumes: [] };
    const invalidCalls = [
      { decisions: [], waves: [wave] },
      { decisions: [{ decision: "d", reason: "" }], waves: [wave] },
      { decisions: DONE.decisions, waves: [{ ...wave, tag: "m9/x" }] },
      { decisions: DONE.decisions, waves: [{ ...wave, consumes: ["absent"] }] },
    ];
    for (const call of invalidCalls) {
      const result = await done.execute("call", call);
      expect(result.isError).toBe(true);
      expect(result.terminate).toBeUndefined();
    }
    const valid = { decisions: DONE.decisions, waves: [wave] };
    const result = await done.execute("call", valid);
    expect(result.terminate).toBe(true);
    expect(result.details).toEqual(valid);
    } finally {
      unassign();
      restoreEnv(savedEnv);
    }
  });
});

describe("runArchitect", () => {
  test("writes the contracts, records the done turn and maps each wave's contracts", async () => {
    const plan = await plannedPlan();
    process.env.FAKE_ARCHITECT = JSON.stringify({ contracts: [{ name: "api", op: { op: "add", path: "shape", description: "The api shape", text: "the api shape" } }], done: DONE });
    expect(await architect(plan)).toBeNull();

    const log = await readArchitectLog(plan.store);
    const turn = log.find((event) => event.kind === "turn") as Extract<ArchitectEvent, { kind: "turn" }>;
    expect(turn.executionPlanAt).toBe((await readExecutionPlan(plan.store))!.at);
    expect(log.at(-1)).toMatchObject({ kind: "end", id: turn.id, state: "done", ...DONE });
    expect(await architectWaveContracts(plan.store)).toEqual(
      new Map([
        ["m1/a", { provides: ["api"], consumes: [] }],
        ["m1/b", { provides: [], consumes: ["api"] }],
      ]),
    );
    expect(readStore(storeRoot(), plan.store).memories["run/contract/api/shape"]).toBeDefined();

    const brief = readFileSync(join(architectDir(plan.store), turn.id, "brief.md"), "utf8");
    for (const part of ["THE PLAN DOCUMENT", READING_FILE, "The topic fact", "core rules hold"]) expect(brief).toContain(part);
    expect(brief).not.toContain("## The reading lists of the waves not started");
    const architectOrder = ["## The repository's map", "## The plan\n", "## The plan's contracts", "# Architecting the plan", "The code is in"].map((part) => brief.indexOf(part));
    expect(architectOrder.every((index, at) => index >= 0 && (at === 0 || index > architectOrder[at - 1]!))).toBe(true);

    const rpc = noted<{ type: string; provider?: string; modelId?: string; level?: string }>("rpc");
    const model = rpc.findLast((command) => command.type === "set_model")!;
    const settings = resolveSettings([await loadSettings(plan.repo)]);
    expect(settings.roles.architect).toBe("big");
    expect(`${model.provider}/${model.modelId}`).toBe(settings.models.big);
    expect(rpc.findLast((command) => command.type === "set_thinking_level")?.level).toBe("medium");
    expect(log.filter((event) => event.kind === "launch")).toMatchObject([{ id: turn.id, agent: { tier: "big", model: settings.models.big, thinking: "medium" } }]);
    expect(git(plan.repo, "worktree", "list")).not.toContain("architect-");
  });

  test("a turn without architect_done fails and keeps the earlier done turn's contracts", async () => {
    const plan = await plannedPlan();
    process.env.FAKE_ARCHITECT = JSON.stringify({ contracts: [{ name: "api", op: { op: "add", path: "shape", description: "The api shape", text: "the api shape" } }], done: DONE });
    expect(await architect(plan)).toBeNull();
    const earlier = await architectWaveContracts(plan.store);
    delete process.env.FAKE_ARCHITECT;
    // A warm host keeps the environment it started with: the next turn needs a host without the knob.
    await stopSlotHosts();

    const error = await architect(plan);
    expect(error).toContain("architect_done");
    expect((await ends(plan)).at(-1)).toMatchObject({ state: "failed", error });
    expect(await architectWaveContracts(plan.store)).toEqual(earlier);
  });
});

/** Ends the host of every pi-slot (SIGTERM), waiting until each lock is free. */
async function stopSlotHosts(): Promise<void> {
  for (const { slot } of (await lookPiSlots()).slots) {
    if (!(await lockHeld(slot.hostLock))) continue;
    process.kill(Number(readFileSync(slot.hostLock, "utf8").split(" ")[0]), "SIGTERM");
    await until(async () => !(await lockHeld(slot.hostLock)));
  }
}
