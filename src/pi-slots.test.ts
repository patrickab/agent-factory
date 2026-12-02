import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { caseDir, git, makeRepo, useCoreFixture } from "./core-test-kit.ts";
import { procStart } from "./lock.ts";
import { acquireSlot, lookPiSlots, piSlotCap, type SlotLease, type SlotOwner } from "./pi-slots.ts";
import { detachOrphanedBranch } from "./core-waves.ts";
import { writeTask } from "./tasks.ts";

useCoreFixture();

const GIB = 2 ** 30;
const never = (): boolean => false;

function commit(repo: string, file: string): string {
  writeFileSync(join(repo, file), file);
  git(repo, "add", "-A");
  git(repo, "commit", "--quiet", "-m", file);
  return git(repo, "rev-parse", "HEAD");
}

async function acquire(repo: string, owner: SlotOwner, stop = never): Promise<SlotLease | null> {
  return await acquireSlot({ repo, checkout: { commit: git(repo, "rev-parse", "HEAD") }, owner, stop });
}

async function waitForWaiting(count: number): Promise<SlotOwner[]> {
  for (;;) {
    const { waiting } = await lookPiSlots();
    if (waiting.length === count) return waiting;
    await Bun.sleep(50);
  }
}

describe("piSlotCap", () => {
  const cases: { memoryGib: number; env: Record<string, string>; cap: number }[] = [
    { memoryGib: 16, env: {}, cap: 2 },
    { memoryGib: 24, env: {}, cap: 10 },
    { memoryGib: 47, env: {}, cap: 10 },
    { memoryGib: 48, env: {}, cap: 20 },
    { memoryGib: 48, env: { FACTORY_PI_SLOTS: "3" }, cap: 3 },
  ];
  for (const { memoryGib, env, cap } of cases) {
    test(`${memoryGib} GiB ${JSON.stringify(env)} -> ${cap}`, () => {
      expect(piSlotCap(env, memoryGib * GIB)).toBe(cap);
    });
  }
});

describe("acquireSlot on temp git repositories", () => {
  test("a released slot of the repository is reused at the new commit", async () => {
    process.env.FACTORY_PI_SLOTS = "2";
    const repo = makeRepo(true, "a");
    commit(repo, "x");
    const first = (await acquire(repo, { kind: "task", id: "t1" }))!;
    await first.release();
    const commitY = commit(repo, "y");

    const second = (await acquire(repo, { kind: "wave", id: "w1" }))!;

    expect(second.slot).toEqual(first.slot);
    expect(git(second.slot.dir, "rev-parse", "HEAD")).toBe(commitY);
    const look = await lookPiSlots();
    expect(look.slots.map(({ slot, owner }) => ({ id: slot.id, owner }))).toEqual([{ id: first.slot.id, owner: { kind: "wave", id: "w1" } }]);
  });

  test("queued owners get the slot first in first out, whatever their kind", async () => {
    process.env.FACTORY_PI_SLOTS = "1";
    const repo = makeRepo(true, "a");
    const holder = (await acquire(repo, { kind: "wave", id: "w1" }))!;
    const task = acquire(repo, { kind: "task", id: "t1" });
    await waitForWaiting(1);
    const scout = acquire(repo, { kind: "scout", id: "s1" });

    expect(await waitForWaiting(2)).toEqual([
      { kind: "task", id: "t1" },
      { kind: "scout", id: "s1" },
    ]);
    await holder.release();
    const first = await Promise.race([scout.then(() => "scout"), task.then(() => "task")]);
    expect(first).toBe("task");
    await (await task)!.release();
    await (await scout)!.release();
  });

  test("a child gets a slot above the cap at once, removed again at its release", async () => {
    process.env.FACTORY_PI_SLOTS = "1";
    const repo = makeRepo(true, "a");
    const holder = (await acquire(repo, { kind: "task", id: "t1" }))!;

    const child = (await acquireSlot({ repo, checkout: { commit: git(repo, "rev-parse", "HEAD") }, owner: { kind: "scout", id: "s1" }, child: true, stop: never }))!;

    expect(child.slot.id).not.toBe(holder.slot.id);
    const look = await lookPiSlots();
    expect(look.slots).toHaveLength(2);
    expect(look.waiting).toEqual([]);
    await child.release();
    expect((await lookPiSlots()).slots.map(({ slot }) => slot.id)).toEqual([holder.slot.id]);
    expect(existsSync(child.slot.dir)).toBe(false);
    await holder.release();
  });

  test("at the cap a free slot of another repository is evicted, its host ended", async () => {
    process.env.FACTORY_PI_SLOTS = "1";
    const repoA = makeRepo(true, "a");
    const repoB = makeRepo(true, "b");
    const slotA = (await acquire(repoA, { kind: "task", id: "t1" }))!;
    await slotA.release();
    const host = Bun.spawn(["sleep", "600"]);
    mkdirSync(dirname(slotA.slot.hostLock), { recursive: true });
    writeFileSync(slotA.slot.hostLock, `${host.pid} ${await procStart(host.pid)}\n`);

    const slotB = (await acquire(repoB, { kind: "task", id: "t2" }))!;

    expect(await host.exited).not.toBe(0);
    expect(existsSync(slotA.slot.dir)).toBe(false);
    expect(git(repoA, "worktree", "list")).not.toContain(slotA.slot.dir);
    expect((await lookPiSlots()).slots.map(({ slot }) => slot.repo)).toEqual([slotB.slot.repo]);
  });

  test("a child's slot above the cap is removed although its detach fails", async () => {
    process.env.FACTORY_PI_SLOTS = "1";
    const repo = makeRepo(true, "a");
    const holder = (await acquire(repo, { kind: "task", id: "t1" }))!;
    const child = (await acquireSlot({ repo, checkout: { commit: git(repo, "rev-parse", "HEAD") }, owner: { kind: "scout", id: "s1" }, child: true, stop: never }))!;

    rmSync(child.slot.dir, { recursive: true, force: true });
    await expect(child.release()).rejects.toThrow();

    expect((await lookPiSlots()).slots.map(({ slot }) => slot.id)).toEqual([holder.slot.id]);
    await holder.release();
  });

  test("detachOrphanedBranch skips a registered slot whose folder is missing", async () => {
    process.env.FACTORY_PI_SLOTS = "2";
    const repo = makeRepo(true, "a");
    const lease = (await acquire(repo, { kind: "task", id: "t1" }))!;
    rmSync(lease.slot.dir, { recursive: true, force: true });

    await detachOrphanedBranch(repo, git(repo, "rev-parse", "--abbrev-ref", "HEAD"));
  });

  test("a queued acquire whose stop turns true returns null and leaves the slot alone", async () => {
    process.env.FACTORY_PI_SLOTS = "1";
    const repoA = makeRepo(true, "a");
    const repoB = makeRepo(true, "b");
    const holder = (await acquire(repoA, { kind: "task", id: "t1" }))!;
    let isStopped = false;
    const queued = acquire(repoB, { kind: "task", id: "t2" }, () => isStopped);
    await waitForWaiting(1);
    isStopped = true;

    expect(await queued).toBeNull();
    const look = await lookPiSlots();
    expect(existsSync(holder.slot.dir)).toBe(true);
    expect(look.slots.map(({ slot, owner }) => ({ id: slot.id, owner }))).toEqual([{ id: holder.slot.id, owner: { kind: "task", id: "t1" } }]);
    expect(look.waiting).toEqual([]);
  });

  test("a slot whose holder process ended without release is free", async () => {
    process.env.FACTORY_PI_SLOTS = "1";
    const repo = makeRepo(true, "a");
    const script = join(caseDir, "hold.ts");
    const checkout = { commit: git(repo, "rev-parse", "HEAD") };
    writeFileSync(
      script,
      `import { acquireSlot } from ${JSON.stringify(join(import.meta.dir, "pi-slots.ts"))};\n` +
        `const lease = await acquireSlot({ repo: ${JSON.stringify(repo)}, checkout: ${JSON.stringify(checkout)}, owner: { kind: "task", id: "dead" }, stop: () => false });\n` +
        `console.log(lease!.slot.id);\n`,
    );
    const child = Bun.spawn(["bun", script], { stdout: "pipe", env: process.env });
    expect(await child.exited).toBe(0);
    const deadSlotId = (await new Response(child.stdout).text()).trim();

    const lease = (await acquire(repo, { kind: "task", id: "alive" }))!;

    expect(lease.slot.id).toBe(deadSlotId);
    await lease.release();
  });

  test("a dead task holder's work is committed on its branch before another owner gets the slot", async () => {
    process.env.FACTORY_PI_SLOTS = "1";
    const repo = makeRepo(true, "a");
    const baseSha = git(repo, "rev-parse", "HEAD");
    const mainBranch = git(repo, "branch", "--show-current");
    const id = crypto.randomUUID();
    const branch = `task-${id}`;
    git(repo, "branch", branch);
    const sessionDir = join(caseDir, "sessions");
    mkdirSync(sessionDir, { recursive: true });
    const taskEntry = { type: "custom", customType: "factory-task", data: { branch, mainBranch, baseSha } };
    writeFileSync(join(sessionDir, `2026_${id}.jsonl`), `${JSON.stringify(taskEntry)}\n`);
    await writeTask({ id, repo, branch, title: "feat: dead", sessionId: id, sessionDir, createdAt: "2026-01-01T00:00:00.000Z", tag: "t", plan: null, wave: null, origin: null, start: "" });
    const script = join(caseDir, "hold-task.ts");
    writeFileSync(
      script,
      `import { writeFileSync } from "node:fs";\n` +
        `import { acquireSlot } from ${JSON.stringify(join(import.meta.dir, "pi-slots.ts"))};\n` +
        `const lease = await acquireSlot({ repo: ${JSON.stringify(repo)}, checkout: { branch: ${JSON.stringify(branch)} }, owner: { kind: "task", id: ${JSON.stringify(id)} }, stop: () => false });\n` +
        `writeFileSync(lease!.slot.dir + "/work.txt", "work");\n`,
    );
    expect(await Bun.spawn(["bun", script], { env: process.env }).exited).toBe(0);

    const lease = (await acquire(repo, { kind: "wave", id: "w1" }))!;

    expect(git(repo, "log", "-1", "--format=%s", branch)).toBe("chore: the task's work at rest");
    expect(git(repo, "show", `${branch}:work.txt`)).toBe("work");
    expect(git(lease.slot.dir, "status", "--porcelain")).toBe("");
    expect(git(lease.slot.dir, "rev-parse", "HEAD")).toBe(baseSha);
    await lease.release();
  });
});
