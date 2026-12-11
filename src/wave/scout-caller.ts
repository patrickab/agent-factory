/**
 * Who starts a scout (`scoutCallerOf`): the owner of the pi-slot folder it is started in (a wave, a plan, a task), else
 * the calling session; with the store of its plan and the overrides of the wave whose models it runs on.
 * - Lives in wave/, not beside `agents/scouts.ts`: it reads task and wave records, which lie above agents
 * - A wave gone (removed) leaves its caller without plan or overrides
 */
import { sep } from "node:path";
import type { WaveOverrides } from "../answers.ts";
import type { AgentCaller } from "../agents/agent-runs.ts";
import { realPath } from "../agents/scouts.ts";
import { lookPiSlots } from "../pool/pi-slots.ts";
import { readTask } from "../task/tasks.ts";
import { FactoryError } from "../base/util.ts";
import type { WaveFile } from "./wave-record.ts";
import { readWave } from "./wave-store.ts";

function inside(dir: string, root: string): boolean {
  const real = realPath(root);
  return dir === real || dir.startsWith(real + sep);
}

async function waveOrUndefined(id: string): Promise<WaveFile | undefined> {
  return readWave(id).catch((error: unknown) => {
    if (error instanceof FactoryError && error.code === "not_found") return undefined;
    throw error;
  });
}

/** The caller of a scout started in `dir` (a real path), the store of its plan and the overrides of the wave whose models it runs on. */
export async function scoutCallerOf(dir: string, origin: string | undefined): Promise<{ caller: AgentCaller; plan: string | null; waveOverrides: WaveOverrides | null }> {
  const owner = (await lookPiSlots()).slots.find(({ slot }) => inside(dir, slot.dir))?.owner;
  if (owner?.kind === "wave") {
    const wave = await waveOrUndefined(owner.id);
    return { caller: { kind: "wave", id: owner.id }, plan: wave?.declaration.plan ?? null, waveOverrides: wave?.declaration.overrides ?? null };
  }
  if (owner?.kind === "plan") return { caller: { kind: "plan", id: owner.id }, plan: owner.id, waveOverrides: null };
  const task = owner?.kind === "task" ? await readTask(owner.id) : undefined;
  if (!task) return { caller: { kind: "session", id: origin ?? null }, plan: null, waveOverrides: null };
  const wave = task.wave === null ? undefined : await waveOrUndefined(task.wave);
  return { caller: { kind: "task", id: task.id }, plan: task.plan, waveOverrides: wave?.declaration.overrides ?? null };
}
