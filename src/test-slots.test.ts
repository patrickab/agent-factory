import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runGateStep } from "./flaky-rerun.ts";
import { type CommandResult, runCommand } from "./run.ts";
import { freeSlots, type SlotPool, slotCounts, slotPool, slotWaiting, takeSlot } from "./test-slots.ts";
import { procStart } from "./lock.ts";
import { until } from "./core-test-kit.ts";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function pool(count: number, extra: Partial<SlotPool> = {}): SlotPool {
  const dir = mkdtempSync(join(tmpdir(), "factory-slots-"));
  dirs.push(dir);
  return { dir: join(dir, "slots"), count, env: {}, held: false, pollMs: 20, ...extra };
}

const OK: CommandResult = { exitCode: 0, killed: false, timedOut: false, durationMs: 1, stdout: "", stdoutTruncated: false, output: "" };

describe("test slots", () => {
  test("freeSlots counts the slots nobody holds", async () => {
    const slots = pool(2);
    expect(await freeSlots(slots)).toBe(2);
    const release = await takeSlot(slots);
    expect(await freeSlots(slots)).toBe(1);
    await release!();
    expect(await freeSlots(slots)).toBe(2);
  });

  test("K+1 gate runs: one waits, shown as waiting, and runs when a slot frees", async () => {
    const slots = pool(2);
    const started: number[] = [];
    const gates = [0, 1, 2].map(() => Promise.withResolvers<void>());
    const steps = [0, 1, 2].map((index) =>
      runGateStep(["gate", String(index)], async () => {
        started.push(index);
        await gates[index].promise;
        return OK;
      }, () => false, slots),
    );
    await until(() => started.length === 2);
    // The third is waiting for a slot, not started.
    await until(() => slotWaiting([process.pid], slots.dir));
    expect(started.length).toBe(2);
    const waiting = [0, 1, 2].find((index) => !started.includes(index))!;
    gates[started[0]].resolve();
    await until(() => started.length === 3);
    expect(started[2]).toBe(waiting);
    expect(await slotWaiting([process.pid], slots.dir)).toBe(false);
    for (const gate of gates) gate.resolve();
    for (const step of await Promise.all(steps)) expect(step.result.exitCode).toBe(0);
  });

  test("a killed holder frees its slot", async () => {
    const slots = pool(1);
    const script = `import { takeSlot } from ${JSON.stringify(join(import.meta.dir, "test-slots.ts"))};
await takeSlot(${JSON.stringify(slots)}); console.log("held"); await Bun.sleep(60_000);`;
    const holder = Bun.spawn(["bun", "-e", script], { stdout: "pipe", stderr: "inherit" });
    const reader = holder.stdout.getReader();
    const { value } = await reader.read();
    expect(new TextDecoder().decode(value)).toContain("held");
    let ran = false;
    const step = runGateStep(["gate"], async () => {
      ran = true;
      return OK;
    }, () => false, slots);
    await until(() => slotWaiting([process.pid], slots.dir));
    expect(ran).toBe(false);
    holder.kill("SIGKILL");
    await holder.exited;
    expect((await step).result.exitCode).toBe(0);
    expect(ran).toBe(true);
  });

  test("a cancel ends the wait as a killed run, the command never starts", async () => {
    const slots = pool(1);
    const release = await takeSlot(slots);
    let cancelled = false;
    let ran = false;
    const step = runGateStep(["gate"], async () => {
      ran = true;
      return OK;
    }, () => cancelled, slots);
    await until(() => slotWaiting([process.pid], slots.dir));
    cancelled = true;
    const { result, flaky } = await step;
    expect(result.killed).toBe(true);
    expect(flaky).toBeNull();
    expect(ran).toBe(false);
    expect(await slotWaiting([process.pid], slots.dir)).toBe(false);
    await release!();
  });

  test("a waiting marker whose process is gone, or whose pid another process has now, is ignored and removed", async () => {
    const slots = pool(1);
    const dead = Bun.spawn(["true"]);
    await dead.exited;
    mkdirSync(join(slots.dir, "waiting"), { recursive: true });
    const marker = (pid: number, start: string | null) => join(slots.dir, "waiting", `${pid}-${start}-${crypto.randomUUID()}`);
    const stale = [marker(dead.pid, "1"), marker(process.pid, "1")];
    for (const path of stale) writeFileSync(path, "");
    expect(await slotWaiting([dead.pid, process.pid], slots.dir)).toBe(false);
    for (const path of stale) expect(existsSync(path)).toBe(false);
    // A live one's marker counts and stays.
    const live = marker(process.pid, await procStart(process.pid));
    writeFileSync(live, "");
    expect(await slotWaiting([dead.pid, process.pid], slots.dir)).toBe(true);
    expect(existsSync(live)).toBe(true);
  });

  test("a gate that asks after a waiting agent run is served first", async () => {
    const slots = pool(1);
    const holder = (await takeSlot(slots))!;
    const served: string[] = [];
    const agent = takeSlot(slots).then(async (release) => {
      served.push("agent");
      await release!();
    });
    await until(() => slotWaiting([process.pid], slots.dir));
    const gate = runGateStep(["gate"], async () => {
      served.push("gate");
      return OK;
    }, () => false, slots);
    await until(async () => (await Array.fromAsync(new Bun.Glob("*-gate").scan(join(slots.dir, "waiting")))).length === 1);
    await holder();
    await Promise.all([agent, gate]);
    expect(served).toEqual(["gate", "agent"]);
  });

  test("a waiter that died does not block the queue", async () => {
    const slots = pool(1);
    const dead = Bun.spawn(["true"]);
    await dead.exited;
    mkdirSync(join(slots.dir, "waiting"), { recursive: true });
    writeFileSync(join(slots.dir, "waiting", `${dead.pid}-1-${crypto.randomUUID()}`), "");
    const release = await takeSlot(slots);
    expect(release).not.toBeNull();
    await release!();
  });

  test("queue sizes: tests 1, gates 3 per 16 GB, agents 0.8 per core; each overridable", () => {
    const GB = 2 ** 30;
    const cases: [Record<string, string>, number, number, { test: number; gates: number; agent: number }][] = [
      [{}, 8, 16 * GB, { test: 1, gates: 3, agent: 6 }],
      [{}, 8, 32 * GB, { test: 1, gates: 6, agent: 6 }],
      [{}, 8, 64 * GB, { test: 1, gates: 12, agent: 6 }],
      [{}, 1, 2 * GB, { test: 1, gates: 1, agent: 2 }],
      [{}, 20, 16 * GB, { test: 4, gates: 3, agent: 16 }],
      [{ FACTORY_SLOTS: "2", FACTORY_GATE_SLOTS: "5", FACTORY_AGENTS: "4" }, 8, 16 * GB, { test: 2, gates: 5, agent: 4 }],
    ];
    for (const [env, cores, memory, sizes] of cases) expect(slotCounts(env, cores, memory)).toEqual(sizes);
  });

  test("FACTORY_TEST_JOBS and FACTORY_SLOT_HELD reach the command", async () => {
    const cwd = tmpdir();
    const echo = ["sh", "-c", "echo $FACTORY_TEST_JOBS $FACTORY_SLOT_HELD"];
    const tests = { ...slotPool("test", { FACTORY_SLOTS: "2" }), dir: pool(2).dir };
    const step = await runGateStep(echo, (env) => runCommand(echo, { cwd, env: { ...env, FACTORY_TEST_JOBS: env.FACTORY_TEST_JOBS ?? "unset" } }), () => false, tests);
    expect(step.result.output.trim()).toBe(`${Math.floor(navigator.hardwareConcurrency / 2)} 1`);
  });
});

describe("factory slot", () => {
  const cli = join(import.meta.dir, "cli.ts");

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
