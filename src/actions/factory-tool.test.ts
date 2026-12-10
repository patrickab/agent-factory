import { expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { PARAM_DESCRIPTIONS } from "./action.ts";
import { ACTIONS, type ActionName } from "../core.ts";
import { AGENT_ROLES, type ToolRole } from "../agents/agent-roles.ts";
import { caseDir, makeRepo, prompts, RUN, restingTask, runnerEnded, runnerHolding, until, useCoreFixture } from "../task/core-test-kit.ts";
import { readDecisions } from "../notify/decisions.ts";
import { agentActions, callFactoryTool, factoryToolParameters, hasView, offeredActions } from "./factory-tool.ts";
import { stopRunners } from "../task/launch.ts";
import { writeTask } from "../task/tasks.ts";
import { FactoryError } from "../base/util.ts";
import { appendWaveEvent, createWave, liveWaveRunners, waveLockPath } from "../wave/wave-store.ts";

useCoreFixture();

test.each([
  { actions: ["tasks.get", "waves.get"] as ActionName[], key: "id", expected: { type: "string", description: PARAM_DESCRIPTIONS.id } },
])("factoryToolParameters($actions) holds one schema per key", ({ actions, key, expected }) => {
  const { properties } = factoryToolParameters(actions);
  const declaredKeys = new Set(actions.flatMap((action) => Object.keys(ACTIONS[action].params.properties)));
  expect(new Set(Object.keys(properties))).toEqual(new Set(["action", ...declaredKeys]));
  expect(properties.action.enum).toEqual(actions);
  expect(properties[key]).toEqual(expected);
});

test.each([
  ["coder", "tasks.start"],
  ["coder", "plans.report"],
  ["reviewer", "tasks.list"],
] as [ToolRole, string][])("callFactoryTool refuses %s calling %s", async (role, action) => {
  const call = callFactoryTool({ action }, role, {});
  await expect(call).rejects.toBeInstanceOf(FactoryError);
  await expect(call).rejects.toMatchObject({ code: "invalid" });
});

test("callFactoryTool with role supervisor refuses settings.set and helps with it", async () => {
  const call = callFactoryTool({ action: "settings.set" }, "supervisor", {});
  await expect(call).rejects.toMatchObject({ code: "invalid" });
  const { text } = await callFactoryTool({ action: "help", about: "settings.set" }, "supervisor", {});
  expect(text).toContain("settings.set");
});

test("agentActions(\"supervisor\") all have a view and hold every action the factory calls as supervisor", () => {
  const offered = agentActions("supervisor");
  expect(offered.filter((name) => !hasView(name))).toEqual([]);
  expect(offered).toEqual(expect.arrayContaining(["waves.add", "tasks.update", "tasks.retry", "tasks.message", "plans.get", "plans.finish", "scouts.start"]));
});

test("offeredActions(\"supervisor\") leaves out the repair actions, which stay callable", async () => {
  const offered = offeredActions("supervisor");
  expect(offered.filter((name) => ACTIONS[name].repair === true)).toEqual([]);
  expect(offered).toEqual(expect.arrayContaining(["waves.list", "waves.get", "plans.get", "plans.report", "contracts.apply"]));
  expect(offered).not.toContain("plans.finish");
  const call = callFactoryTool({ action: "plans.finish", plan: "/no/such/plan" }, "supervisor", {});
  await expect(call).rejects.toMatchObject({ code: "not_found" });
});

const OFFERED_BY_ROLE: Record<string, ActionName[]> = {
  coder: ["help", "tasks.list", "tasks.get", "tasks.diff", "waves.get"],
  documenter: ["help", "tasks.list", "tasks.get", "tasks.diff", "waves.get"],
  reviewer: [],
  "task-reviewer": [],
  scout: [],
  orchestrator: ["waves.add", "tasks.update", "tasks.retry", "tasks.message"],
  architect: [],
};

test.each([...AGENT_ROLES])("offeredActions(%s) is the role's declared list", (role) => {
  expect(offeredActions(role)).toEqual(OFFERED_BY_ROLE[role]!);
});

test("an orchestrator's tasks.retry acts on its own wave's task by key, and its decision is the declaring session's", async () => {
  const repo = makeRepo(true, "repo-orchestrator-retry");
  const blocked = await restingTask(repo, "blocked");
  const declare = async (n: number, origin: string | null) => {
    const wave = `62000000-${RUN}-4000-8000-00000000000${n}`;
    await createWave({ id: wave, repo, tag: `plan/o${n}`, plan: null, title: "feat: Wave", request: "r", branch: `main-plan-o${n}`, target: "main", base: "abc", origin, createdAt: "2026-01-01T00:00:00.000Z", overrides: {} });
    return wave;
  };
  const origin = `declaring-session-${RUN}`;
  const ownWave = await declare(1, origin);
  const otherWave = await declare(2, null);
  await appendWaveEvent(ownWave, { kind: "tasks", tasks: [{ key: "a", title: "feat: Task a", request: "do a", after: [], id: blocked.id }] });
  await appendWaveEvent(ownWave, { kind: "task", key: "a", taskId: blocked.id, sessionId: blocked.sessionId });
  const record = { ...blocked, wave: ownWave };
  await writeTask(record);
  // A stand-in of the wave's runner holds its lock, so the retry's poke starts none.
  const runnerEnd = join(caseDir, "orchestrator-retry-runner-end");
  const waveRunner = await runnerHolding(waveLockPath(ownWave), ownWave, { ...process.env, FAKE_RUNNER_END: runnerEnd });
  await until(async () => (await liveWaveRunners(ownWave)).length === 1);
  try {
    const params = { action: "tasks.retry", wave: otherWave, key: "a", message: "try the other way" };
    const { result } = await callFactoryTool(params, "orchestrator", { wave: ownWave, origin: "orchestrator-session" });
    expect((result as { id: string }).id).toBe(record.id);
    await until(() => prompts().includes("try the other way"));
    expect(await readDecisions(origin)).toHaveLength(1);
    expect(await readDecisions("orchestrator-session")).toEqual([]);
  } finally {
    await stopRunners(record);
    await until(() => runnerEnded(record));
    writeFileSync(runnerEnd, "");
    await waveRunner.exited;
  }
}, 30_000);
