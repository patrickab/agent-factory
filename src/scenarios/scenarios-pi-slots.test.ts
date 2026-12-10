/** Pi-slots end to end (`scenario-kit.ts`): the cap queues a task, and a full pool evicts its least recently used free slot. */
import { expect } from "bun:test";
import { existsSync } from "node:fs";
import { lookPiSlots, type PiSlot } from "../pool/pi-slots.ts";
import { scenario, write, type Script } from "./scenario-kit.ts";

/** A coder held at its first model call until its gate opens: `HOLD <name>` in the request names the gate. */
function heldCoders(): { script: Script; open(name: string): void } {
  const gates = new Map<string, { promise: Promise<void>; resolve: () => void }>();
  const gate = (name: string) => {
    if (!gates.has(name)) {
      const { promise, resolve } = Promise.withResolvers<void>();
      gates.set(name, { promise, resolve });
    }
    return gates.get(name)!;
  };
  const script: Script = async ({ prompt }) => {
    const name = prompt.match(/HOLD (\S+)/)?.[1];
    if (name === undefined) return undefined;
    await gate(name).promise;
    return [write(`${name}.txt`, `${name}\n`)];
  };
  return { script, open: (name) => gate(name).resolve() };
}

async function slotOf(taskId: string): Promise<PiSlot | undefined> {
  const look = await lookPiSlots();
  return look.slots.find(({ owner }) => owner?.kind === "task" && owner.id === taskId)?.slot;
}

const queueing = heldCoders();
scenario(
  "S14 at the cap a second task queues for the pi-slot and runs in the same one once the first rests",
  queueing.script,
  async (c) => {
    process.env.FACTORY_PI_SLOTS = "1";
    const first = await c.act("tasks.start", { title: "feat: add one", request: "HOLD one" });
    await c.until(async () => (await slotOf(first.id)) !== undefined);
    const firstSlot = (await slotOf(first.id))!;

    const second = await c.act("tasks.start", { title: "feat: add two", request: "HOLD two" });
    await c.until(async () => (await lookPiSlots()).waiting.some((owner) => owner.id === second.id));
    expect((await c.act("tasks.get", { id: second.id })).waitingForSlot).toBeDefined();
    expect((await lookPiSlots()).slots.map(({ slot }) => slot.id)).toEqual([firstSlot.id]);

    queueing.open("one");
    await c.until(async () => (await slotOf(second.id)) !== undefined && (await lookPiSlots()).waiting.length === 0);
    await c.wait({ ids: [first.id] });
    expect((await c.act("tasks.get", { id: first.id })).state).toBe("done");
    expect((await slotOf(second.id))!.id).toBe(firstSlot.id);
    expect((await c.act("tasks.get", { id: second.id })).waitingForSlot).toBeUndefined();
    expect((await lookPiSlots()).waiting).toEqual([]);

    queueing.open("two");
    await c.wait({ ids: [second.id] });
    expect((await c.act("tasks.get", { id: second.id })).state).toBe("done");
  },
  {},
  120_000,
);

const eviction = heldCoders();
scenario(
  "S15 a full pool evicts the least recently used free slot for another repository",
  eviction.script,
  async (c) => {
    process.env.FACTORY_PI_SLOTS = "2";
    const repoB = await c.addRepo("repo-b");
    let mostSlots = 0;
    const countSlots = async () => {
      const count = (await lookPiSlots()).slots.length;
      mostSlots = Math.max(mostSlots, count);
      return count;
    };

    const older = await c.act("tasks.start", { title: "feat: add one", request: "HOLD one" });
    const newer = await c.act("tasks.start", { title: "feat: add two", request: "HOLD two" });
    await c.until(async () => (await slotOf(older.id)) !== undefined && (await slotOf(newer.id)) !== undefined);
    const olderSlot = (await slotOf(older.id))!;
    const newerSlot = (await slotOf(newer.id))!;
    eviction.open("one");
    await c.wait({ ids: [older.id] });
    eviction.open("two");
    await c.wait({ ids: [newer.id] });
    expect(await countSlots()).toBe(2);

    const other = await c.act("tasks.start", { title: "feat: add three", request: "HOLD three" }, repoB);
    await c.until(async () => {
      await countSlots();
      return (await slotOf(other.id)) !== undefined;
    });
    const otherSlot = (await slotOf(other.id))!;
    expect(otherSlot.repo).toBe(repoB);
    expect(existsSync(olderSlot.dir)).toBe(false);
    expect(c.git("worktree", "list", "--porcelain")).not.toContain(olderSlot.dir);
    expect(existsSync(newerSlot.dir)).toBe(true);
    expect((await lookPiSlots()).slots.map(({ slot }) => slot.id).sort()).toEqual([newerSlot.id, otherSlot.id].sort());

    eviction.open("three");
    await c.wait({ ids: [other.id] });
    await countSlots();
    expect(mostSlots).toBeLessThanOrEqual(2);
  },
  {},
  120_000,
);
