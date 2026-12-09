import { writePlanFile } from "./plan-file.ts";
/** The architect's turn (`architect.ts`) and its tools in the role child's extension, over the fixture of `core-test-kit.ts`. */
import { describe, expect } from "bun:test";
import { mkdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { callAction } from "./core.ts";
import { startPlanStore, assignAgentValues, caseDir, caseTests, git, makeRepo, noted, restoreEnv, until, useCoreFixture } from "./core-test-kit.ts";
import { lookPiSlots } from "./pi-slots.ts";
import { architectDir, readArchitectLog, runArchitect, type ArchitectEvent } from "./architect.ts";
import { readStore, writeStore } from "./store-test-kit.ts";
import { openBrainstorm } from "./brainstorm.ts";
import { listWaves } from "./waves.ts";
import { readPlan } from "./feature-plans.ts";
import { lockHeld } from "./lock.ts";
import { loadSettings, resolveSettings } from "./settings.ts";
import defaultExtension from "./pi/reviewer-tool.ts";

useCoreFixture();
const test = caseTests();

type Plan = { repo: string; store: string };
type Execute = (id: string, params: unknown) => Promise<{ isError?: boolean; terminate?: boolean; details?: unknown }>;

const storeRoot = () => join(caseDir, "stores");
const READING_FILE = "map/area/topic";
const DONE = {
  decisions: [{ decision: "m1/a owns the api", reason: "it builds the server" }],
  specifications: [
    { specification: "specification-1", provides: ["api"], consumes: [] },
    { specification: "specification-2", provides: [], consumes: ["api"] },
  ],
};

/** A started plan with goal `a`, the map fact `map/area/topic` and contract `core`. */
async function plannedPlan(): Promise<Plan> {
  mkdirSync(storeRoot(), { recursive: true });
  Object.assign(process.env, { MEMORY_STORE_ROOT: storeRoot() });
  const repo = makeRepo(true, "repo");
  await callAction("repos.add", {}, { cwd: repo });
  const { store } = await startPlanStore(repo);
  await writePlanFile(store, [{ id: "a", title: "Goal a", requirements: ["REQ-A"] }]);
  const mapStore = basename(repo);
  const mapData = readStore(storeRoot(), mapStore);
  writeStore(storeRoot(), mapStore, { ...mapData, dirs: ["map"], descriptions: { [READING_FILE]: "Topic" }, memories: { ...mapData.memories, [READING_FILE]: [`The topic fact\nfiles: a.txt\n(explored at ${git(repo, "rev-parse", "HEAD")})`] } });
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
  test("refuses an incomplete call or an unknown contract without ending the turn and ends it with a valid one", async () => {
    const plan = await plannedPlan();
    const savedEnv = { ...process.env };
    const unassign = assignAgentValues({ FACTORY_ARCHITECT_PLAN: plan.store, FACTORY_AGENT_ROLE: "architect" });
    try {
    const tools = new Map<string, { execute: Execute }>();
    defaultExtension({ registerTool: (tool: { name: string; execute: Execute }) => tools.set(tool.name, tool), on: () => {} } as unknown as ExtensionAPI);
    const done = tools.get("architect_done")!;
    const wave = { specification: "specification-1", provides: ["core"], consumes: [] };
    const invalidCalls = [
      { decisions: [], specifications: [wave] },
      { decisions: [{ decision: "d", reason: "" }], specifications: [wave] },
      { decisions: DONE.decisions, specifications: [{ ...wave, consumes: ["absent"] }] },
    ];
    for (const call of invalidCalls) {
      const result = await done.execute("call", call);
      expect(result.isError).toBe(true);
      expect(result.terminate).toBeUndefined();
    }
    const valid = { decisions: DONE.decisions, specifications: [wave] };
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
  test("writes the contracts and records the done turn with each specification's contracts", async () => {
    const plan = await plannedPlan();
    process.env.FAKE_ARCHITECT = JSON.stringify({ contracts: [{ name: "api", op: { op: "add", path: "shape", description: "The api shape", text: "the api shape" } }], done: DONE });
    expect(await architect(plan)).toBeNull();

    const log = await readArchitectLog(plan.store);
    const turn = log.find((event) => event.kind === "turn") as Extract<ArchitectEvent, { kind: "turn" }>;
    expect(log.at(-1)).toMatchObject({ kind: "end", id: turn.id, state: "done", ...DONE });
    expect(readStore(storeRoot(), plan.store).memories["run/contract/api/shape"]).toBeDefined();

    const brief = readFileSync(join(architectDir(plan.store), turn.id, "brief.md"), "utf8");
    for (const part of ["THE PLAN DOCUMENT", READING_FILE, "map/area/topic", "core rules hold"]) expect(brief).toContain(part);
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

  test("a turn without architect_done fails and keeps the earlier done turn", async () => {
    const plan = await plannedPlan();
    process.env.FAKE_ARCHITECT = JSON.stringify({ contracts: [{ name: "api", op: { op: "add", path: "shape", description: "The api shape", text: "the api shape" } }], done: DONE });
    expect(await architect(plan)).toBeNull();
    const earlier = (await ends(plan)).at(-1);
    delete process.env.FAKE_ARCHITECT;
    // A warm host keeps the environment it started with: the next turn needs a host without the knob.
    await stopSlotHosts();

    const error = await architect(plan);
    expect(error).toContain("architect_done");
    const turnEnds = await ends(plan);
    expect(turnEnds.at(-1)).toMatchObject({ state: "failed", error });
    expect(turnEnds.at(-2)).toEqual(earlier!);
  });
});

describe("approval with the architect", () => {
  const API_CONTRACT = { name: "c", op: { op: "add", path: "shape", description: "The c shape", text: "the c shape" } };
  const specification = (title: string) => ({ plan_name: "p", title, today: [], requirements: [`REQ ${title}`], constraints: [] });

  /** A registered repository whose brainstorm holds specifications A and B and the unapproved plan `p`. */
  async function approvablePlan(architect: "yes" | "no", titles: string[]) {
    mkdirSync(storeRoot(), { recursive: true });
    Object.assign(process.env, { MEMORY_STORE_ROOT: storeRoot() });
    const repo = makeRepo(true, "repo");
    await callAction("repos.add", {}, { cwd: repo });
    const brainstorm = await openBrainstorm(repo);
    for (const title of titles) await brainstorm.logs.specification.add(specification(title), "user");
    const plan = await brainstorm.logs.plan.add({ plan_name: "p", approved: "no", architect }, "user");
    const approve = () => callAction("brainstorm.call", { repo, record: "plan", op: "edit", id: plan.id, based_on_seq: plan.seq, data: { approved: "yes" } });
    const waves = async () => (await listWaves(repo)).map((wave) => wave.declaration);
    return { repo, store: `${basename(repo)}/p`, approve, waves };
  }

  test("declares no wave before the architect's done turn, then each wave with its specification's contracts", async () => {
    const plan = await approvablePlan("yes", ["feat: a", "feat: b"]);
    process.env.FAKE_ARCHITECT = JSON.stringify({ contracts: [API_CONTRACT], done: { decisions: DONE.decisions, specifications: [{ specification: "specification-1", provides: ["c"], consumes: [] }, { specification: "specification-2", provides: [], consumes: ["c"] }] } });
    await plan.approve();
    expect(await plan.waves()).toEqual([]);

    await until(async () => (await plan.waves()).length === 2);
    expect((await ends(plan)).map((end) => end.state)).toEqual(["done"]);
    expect((await plan.waves()).map((wave) => [wave.goals, wave.contracts])).toEqual([
      [["specification-1"], ["c"]],
      [["specification-2"], ["c"]],
    ]);
    expect(readStore(storeRoot(), plan.store).memories["run/contract/c/shape"]).toBeDefined();
  });

  test("declares the wave at once and runs no architect turn by default", async () => {
    const plan = await approvablePlan("no", ["feat: a"]);
    await plan.approve();
    expect((await plan.waves()).map((wave) => wave.goals)).toEqual([["specification-1"]]);
    expect(await readArchitectLog(plan.store)).toEqual([]);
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
