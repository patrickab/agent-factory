import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { procAlive, procStart } from "../base/lock.ts";
import { until } from "../task/core-test-kit.ts";
import { piSlotCap } from "./pi-slots.ts";
import { pool, poolSize, type Pool } from "./pool.ts";

const GIB = 2 ** 30;
const POLL_MS = 10;
const never = (): boolean => false;

let dir = "";
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "pool-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const onePool = (): Pool<string> => pool<string>({ dir: join(dir, "pool"), size: 1, pollMs: POLL_MS });

/** Runs `body` in a bun process of its own, with `slots` the one-slot pool of this test. */
function spawnWithPool(body: string): ReturnType<typeof Bun.spawn> {
  const script = join(dir, `${crypto.randomUUID()}.ts`);
  writeFileSync(script, `import { pool } from ${JSON.stringify(join(import.meta.dir, "pool.ts"))};\nconst slots = pool({ dir: ${JSON.stringify(join(dir, "pool"))}, size: 1, pollMs: ${POLL_MS} });\n${body}\n`);
  return Bun.spawn(["bun", script], { stdout: "ignore", stderr: "inherit" });
}

describe("the queue", () => {
  test("priority takers go before the others, then first in first out", async () => {
    const slots = onePool();
    expect(await slots.holdFree()).toBe(1);
    const taken: string[] = [];
    const takeAndRelease = async (owner: string, priority: boolean): Promise<void> => {
      const slot = await slots.take(owner, { choose: () => slots.holdFree(), stop: never, priority });
      taken.push(owner);
      await slots.release(slot!);
    };
    const first = takeAndRelease("first", false);
    await until(async () => (await slots.look()).length === 1);
    const second = takeAndRelease("second", false);
    await until(async () => (await slots.look()).length === 2);
    const gate = takeAndRelease("gate", true);
    await until(async () => (await slots.look()).length === 3);

    expect((await slots.look()).map((waiter) => waiter.owner)).toEqual(["gate", "first", "second"]);
    await slots.release(1);
    await Promise.all([first, second, gate]);
    expect(taken).toEqual(["gate", "first", "second"]);
  });

  test("a waiter's marker is removed once its process died", async () => {
    const slots = onePool();
    await slots.holdFree();
    const waiter = spawnWithPool(`await slots.take("dead", { choose: async () => null, stop: () => false });`);
    await until(async () => (await slots.look()).some((marker) => marker.pid === waiter.pid && marker.parentPid === process.pid));
    waiter.kill("SIGKILL");
    await waiter.exited;

    expect(await slots.look()).toEqual([]);
    expect(readdirSync(join(dir, "pool", "waiting"))).toEqual([]);
  });

  test("a pid is alive only with its start time: a reused pid is dead", async () => {
    const start = (await procStart(process.pid))!;
    const exited = Bun.spawn(["true"]);
    await exited.exited;

    expect(await procAlive(process.pid, start)).toBe(true);
    expect(await procAlive(process.pid, "1")).toBe(false);
    expect(await procAlive(exited.pid, start)).toBe(false);
  });

  test("a hold whose holder process died frees its slot", async () => {
    const holder = spawnWithPool(`if ((await slots.holdFree()) !== 1) process.exit(1);`);
    expect(await holder.exited).toBe(0);

    expect(await onePool().holdFree()).toBe(1);
  });

  test("take answers null when stop turns true while waiting, and leaves the queue", async () => {
    const slots = onePool();
    await slots.holdFree();
    let isStopped = false;
    const waiting = slots.take("stopped", { choose: () => slots.holdFree(), stop: () => isStopped });
    await until(async () => (await slots.look()).length === 1);
    isStopped = true;

    expect(await waiting).toBeNull();
    expect(await slots.look()).toEqual([]);
    expect(await slots.isHeld(1)).toBe(true);
  });

  test("a waiter's wait runs between its looks once it queued, and ends the wait when it answers true", async () => {
    const slots = onePool();
    await slots.holdFree();
    let waits = 0;
    const wait = async (): Promise<boolean> => {
      waits += 1;
      expect((await slots.look()).map((waiter) => waiter.owner)).toEqual(["waiting"]);
      return waits === 2;
    };

    expect(await slots.take("waiting", { choose: () => slots.holdFree(), stop: never, wait })).toBeNull();
    expect(waits).toBe(2);
    expect(await slots.look()).toEqual([]);
  });

  test("a child chooses at once past the waiters", async () => {
    const slots = onePool();
    await slots.holdFree();
    const waiting = slots.take("waiter", { choose: () => slots.holdFree(), stop: never });
    await until(async () => (await slots.look()).length === 1);

    expect(await slots.take("child", { choose: async () => "above the size", stop: never, child: true })).toBe("above the size");
    await slots.release(1);
    expect(await waiting).toBe(1);
  });
});

describe("the size rule", () => {
  const cases: { rule: string; size: (env: Record<string, string>, memoryBytes: number) => number; memoryBytes: number; env: Record<string, string>; expected: number }[] = [
    { rule: "pi-slots", size: piSlotCap, memoryBytes: 16 * GIB, env: {}, expected: 2 },
    { rule: "pi-slots", size: piSlotCap, memoryBytes: 24 * GIB, env: {}, expected: 10 },
    { rule: "pi-slots", size: piSlotCap, memoryBytes: 47 * GIB, env: {}, expected: 10 },
    { rule: "pi-slots", size: piSlotCap, memoryBytes: 48 * GIB, env: {}, expected: 20 },
    { rule: "pi-slots", size: piSlotCap, memoryBytes: 48 * GIB, env: { FACTORY_PI_SLOTS: "3" }, expected: 3 },
    { rule: "pi-slots", size: piSlotCap, memoryBytes: 48 * GIB, env: { FACTORY_PI_SLOTS: "0" }, expected: 20 },
  ];
  for (const { rule, size, memoryBytes, env, expected } of cases) {
    test(`${rule} ${memoryBytes} bytes ${JSON.stringify(env)} -> ${expected}`, () => {
      expect(size(env, memoryBytes)).toBe(expected);
    });
  }

  test("an override is taken only as a positive integer", () => {
    expect([poolSize("5", 1), poolSize("-2", 1), poolSize("1.5", 1), poolSize(undefined, 1)]).toEqual([5, 1, 1, 1]);
  });
});
