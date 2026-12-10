import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type CommandResult, runCommand } from "../base/run.ts";
import { pool } from "./pool.ts";
import { type SlotPool, slotCounts, slotPool, slotWaiting, takeSlot, withSlot } from "./test-slots.ts";
import { until } from "../task/core-test-kit.ts";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function testPool(count: number, extra: Partial<SlotPool> = {}): SlotPool {
  const dir = mkdtempSync(join(tmpdir(), "factory-slots-"));
  dirs.push(dir);
  return { dir: join(dir, "slots"), count, env: {}, held: false, pollMs: 20, ...extra };
}

const OK: CommandResult = { exitCode: 0, killed: false, timedOut: false, durationMs: 1, stdout: "", stdoutTruncated: false, output: "" };

describe("test slots", () => {
  test("K+1 gate runs: one waits, shown as waiting, and runs when a slot frees", async () => {
    const slots = testPool(2);
    const started: number[] = [];
    const gates = [0, 1, 2].map(() => Promise.withResolvers<void>());
    const steps = [0, 1, 2].map((index) =>
      withSlot(slots, () => false, async () => {
        started.push(index);
        await gates[index].promise;
        return OK;
      }),
    );
    await until(() => started.length === 2);
    // The third is waiting for a slot, not started.
    await until(() => slotWaiting([process.pid], slots));
    expect(started.length).toBe(2);
    const waiting = [0, 1, 2].find((index) => !started.includes(index))!;
    gates[started[0]].resolve();
    await until(() => started.length === 3);
    expect(started[2]).toBe(waiting);
    expect(await slotWaiting([process.pid], slots)).toBe(false);
    for (const gate of gates) gate.resolve();
    for (const result of await Promise.all(steps)) expect(result.exitCode).toBe(0);
  });

  test("a cancel ends the wait as a killed run, the command never starts", async () => {
    const slots = testPool(1);
    const release = await takeSlot(slots);
    let cancelled = false;
    let ran = false;
    const step = withSlot(slots, () => cancelled, async () => {
      ran = true;
      return OK;
    });
    await until(() => slotWaiting([process.pid], slots));
    cancelled = true;
    const result = await step;
    expect(result.killed).toBe(true);
    expect(ran).toBe(false);
    expect(await slotWaiting([process.pid], slots)).toBe(false);
    await release!();
  });

  test("a gate that asks after a waiting agent run is served first", async () => {
    const slots = testPool(1);
    const holder = (await takeSlot(slots))!;
    const served: string[] = [];
    const agent = takeSlot(slots).then(async (release) => {
      served.push("agent");
      await release!();
    });
    await until(() => slotWaiting([process.pid], slots));
    const gate = withSlot(slots, () => false, async () => {
      served.push("gate");
      return OK;
    });
    await until(async () => (await pool<string>({ dir: slots.dir, size: 1, pollMs: 20 }).look()).length === 2);
    await holder();
    await Promise.all([agent, gate]);
    expect(served).toEqual(["gate", "agent"]);
  });

  test("queue sizes: tests 1, gates 3 per 16 GB; each overridable", () => {
    const GB = 2 ** 30;
    const cases: [Record<string, string>, number, number, { test: number; gates: number }][] = [
      [{}, 8, 16 * GB, { test: 1, gates: 3 }],
      [{}, 8, 32 * GB, { test: 1, gates: 6 }],
      [{}, 8, 64 * GB, { test: 1, gates: 12 }],
      [{}, 1, 2 * GB, { test: 1, gates: 1 }],
      [{}, 20, 16 * GB, { test: 4, gates: 3 }],
      [{ FACTORY_SLOTS: "2", FACTORY_GATE_SLOTS: "5", FACTORY_AGENTS: "4" }, 8, 16 * GB, { test: 2, gates: 5 }],
    ];
    for (const [env, cores, memory, sizes] of cases) expect(slotCounts(env, cores, memory)).toEqual(sizes);
  });

  test("FACTORY_TEST_JOBS and FACTORY_SLOT_HELD reach the command", async () => {
    const cwd = tmpdir();
    const echo = ["sh", "-c", "echo $FACTORY_TEST_JOBS $FACTORY_SLOT_HELD"];
    const tests = { ...slotPool("test", { FACTORY_SLOTS: "2" }), dir: testPool(2).dir };
    const result = await withSlot(tests, () => false, (env) => runCommand(echo, { cwd, env: { ...env, FACTORY_TEST_JOBS: env.FACTORY_TEST_JOBS ?? "unset" } }));
    expect(result.output.trim()).toBe(`${Math.floor(navigator.hardwareConcurrency / 2)} 1`);
  });
});

describe("factory slot", () => {
  const cli = join(import.meta.dir, "..", "cli.ts");

  function env(agent: string, extra: Record<string, string> = {}): Record<string, string | undefined> {
    const base: Record<string, string | undefined> = { ...process.env, PI_CODING_AGENT_DIR: agent, FACTORY_SLOTS: "1", ...extra };
    if (!("FACTORY_SLOT_HELD" in extra)) delete base.FACTORY_SLOT_HELD;
    if (!("FACTORY_TEST_JOBS" in extra)) delete base.FACTORY_TEST_JOBS;
    return base;
  }

  test("passes the exit code through, the command holding a slot", async () => {
    const agent = mkdtempSync(join(tmpdir(), "factory-slot-cli-"));
    dirs.push(agent);
    const child = Bun.spawn(["bun", cli, "slot", "--", "sh", "-c", "echo $FACTORY_TEST_JOBS $FACTORY_SLOT_HELD; exit 7"], { env: env(agent), stdout: "pipe", stderr: "inherit" });
    expect(await child.exited).toBe(7);
    expect((await new Response(child.stdout).text()).trim()).toBe(`${navigator.hardwareConcurrency} 1`);
  });

  test("with FACTORY_SLOT_HELD set it takes no second slot", async () => {
    const agent = mkdtempSync(join(tmpdir(), "factory-slot-cli-"));
    dirs.push(agent);
    const release = await takeSlot({ dir: join(agent, "factory", "test-slots"), count: 1, env: {}, held: false, pollMs: 20 });
    const child = Bun.spawn(["bun", cli, "slot", "--", "sh", "-c", "exit 3"], { env: env(agent, { FACTORY_SLOT_HELD: "1" }), stdout: "ignore", stderr: "inherit" });
    expect(await child.exited).toBe(3);
    await release!();
  });
});
