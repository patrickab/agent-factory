import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { caseDir, git, makeRepo, useCoreFixture } from "../task/core-test-kit.ts";
import { procStart } from "../base/lock.ts";
import { acquireSlot, lookPiSlots, pinnedSlot, pinSlot, unpinSlot, type PiSlot, type SlotLease, type SlotOwner } from "./pi-slots.ts";
import { detachOrphanedBranch } from "../wave/wave-cancel.ts";
import { writeTask } from "../task/tasks.ts";
import { saveDeadTaskWork } from "../task/merge.ts";

useCoreFixture();

const never = (): boolean => false;

function commit(repo: string, file: string): string {
  writeFileSync(join(repo, file), file);
  git(repo, "add", "-A");
  git(repo, "commit", "--quiet", "-m", file);
  return git(repo, "rev-parse", "HEAD");
}

async function acquire(repo: string, owner: SlotOwner): Promise<SlotLease | null> {
  return await acquireSlot({ repo, checkout: { commit: git(repo, "rev-parse", "HEAD") }, owner, stop: never, saveDeadHolderWork: saveDeadTaskWork });
}

/** One look at the pool: null when the acquire would have to queue. */
async function acquireAtOnce(repo: string, owner: SlotOwner, child = false): Promise<SlotLease | null> {
  return await acquireSlot({ repo, checkout: { commit: git(repo, "rev-parse", "HEAD") }, owner, child, stop: () => true, saveDeadHolderWork: saveDeadTaskWork });
}

async function pin(repo: string, owner: SlotOwner): Promise<PiSlot | null> {
  return await pinSlot({ repo, checkout: { commit: git(repo, "rev-parse", "HEAD") }, owner, saveDeadHolderWork: saveDeadTaskWork });
}

const workspace: SlotOwner = { kind: "workspace", id: "ws1" };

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

  test("a child gets a slot above the cap at once, removed again at its release", async () => {
    process.env.FACTORY_PI_SLOTS = "1";
    const repo = makeRepo(true, "a");
    const holder = (await acquire(repo, { kind: "task", id: "t1" }))!;

    const child = (await acquireSlot({ repo, checkout: { commit: git(repo, "rev-parse", "HEAD") }, owner: { kind: "scout", id: "s1" }, child: true, stop: never, saveDeadHolderWork: saveDeadTaskWork }))!;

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
    const child = (await acquireSlot({ repo, checkout: { commit: git(repo, "rev-parse", "HEAD") }, owner: { kind: "scout", id: "s1" }, child: true, stop: never, saveDeadHolderWork: saveDeadTaskWork }))!;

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

  test("a pinned slot is neither leased, evicted nor removed by later acquires at the cap", async () => {
    process.env.FACTORY_PI_SLOTS = "1";
    const repoA = makeRepo(true, "a");
    const repoB = makeRepo(true, "b");
    const pinned = (await pin(repoA, workspace))!;
    writeFileSync(join(pinned.dir, "open-work.txt"), "work");

    expect(await acquireAtOnce(repoA, { kind: "task", id: "t1" })).toBeNull();
    expect(await acquireAtOnce(repoB, { kind: "task", id: "t2" })).toBeNull();
    const child = (await acquireAtOnce(repoA, { kind: "scout", id: "s1" }, true))!;
    await child.release();

    expect(child.slot.id).not.toBe(pinned.id);
    expect(await pinnedSlot(workspace)).toEqual(pinned);
    expect(existsSync(join(pinned.dir, "open-work.txt"))).toBe(true);
    expect((await lookPiSlots()).slots.map(({ slot, owner }) => ({ id: slot.id, owner }))).toEqual([{ id: pinned.id, owner: workspace }]);
  });

  test("pinSlot answers null when every slot within the cap is held or pinned", async () => {
    process.env.FACTORY_PI_SLOTS = "2";
    const repo = makeRepo(true, "a");
    await pin(repo, workspace);
    const holder = (await acquire(repo, { kind: "task", id: "t1" }))!;

    expect(await pin(repo, { kind: "workspace", id: "ws2" })).toBeNull();
    expect(await pinnedSlot({ kind: "workspace", id: "ws2" })).toBeNull();
    expect((await lookPiSlots()).slots).toHaveLength(2);
    await holder.release();
  });

  test("unpinSlot frees the slot for the next acquire and is a no-op without a pin", async () => {
    process.env.FACTORY_PI_SLOTS = "1";
    const repo = makeRepo(true, "a");
    await unpinSlot(workspace);
    const pinned = (await pin(repo, workspace))!;

    await unpinSlot(workspace);
    await unpinSlot(workspace);

    expect(await pinnedSlot(workspace)).toBeNull();
    const lease = (await acquireAtOnce(repo, { kind: "task", id: "t1" }))!;
    expect(lease.slot).toEqual(pinned);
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
        `import { saveDeadTaskWork } from ${JSON.stringify(join(import.meta.dir, "..", "task", "merge.ts"))};\n` +
        `const lease = await acquireSlot({ repo: ${JSON.stringify(repo)}, checkout: { branch: ${JSON.stringify(branch)} }, owner: { kind: "task", id: ${JSON.stringify(id)} }, stop: () => false, saveDeadHolderWork: saveDeadTaskWork });\n` +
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
