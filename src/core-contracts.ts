/**
 * The core's contract actions (`contracts.apply`) and the check of `waves.start`'s `contracts`.
 * - `contracts.apply`: one memory-store op on one fact, under the contracts lock. An orchestrated wave listing the
 *   contract has its orchestrator told (`orchestrators`), who passes it on to the coders it affects. In a wave declared
 *   with tasks a running task gets the follow-up at once, another started one on its record for its next turn; its stamp
 *   is stored either way, so `contractCheck` says it once. An orchestrator's write (`writeWaveContract`) carries its wave as `orchestrator`,
 *   so the change reaches every other orchestrator whose wave lists the contract and never the writer. The answer and the wave's event name the changed parts (`contractChanges`). Pending tasks read the contract at their launch
 */
import { contractKind, type ContractChange, contractNote, CONTRACT_DIR, contractChanges, isContractName, readContract, reportContractChange, stampOf, WAVE_CONTRACT_PREFIX, withContractsLock } from "./contracts.ts";
import { apply, facts } from "./store.ts";
import { nonEmpty, type Handler, type Params } from "./core-shared.ts";
import { messageTask } from "./launch.ts";
import { readTask, writeTask, type TaskRecord } from "./tasks.ts";
import { FactoryError, isRecord } from "./util.ts";
import { appendWaveEvent, appendWaveEvents, listWaves } from "./waves.ts";

const OPS = ["add", "update", "retire", "write_doc"];

/**
 * The contracts of a wave declared with `contracts` (undefined: none, nothing is read). `core` comes first when the store
 * holds it. Throws `invalid` for a bad name or no `plan`, `refused` for an unknown contract.
 */
export async function waveContracts(plan: string | undefined, raw: string[] | undefined): Promise<string[] | undefined> {
  if (raw === undefined) return undefined;
  if (plan === undefined) throw new FactoryError("refused", "waves.start: contracts need plan, the memory-store that holds them");
  const bad = raw.find((name) => !isContractName(name));
  if (bad !== undefined) throw new FactoryError("invalid", `waves.start: ${JSON.stringify(bad)} is no contract name (A-Z a-z 0-9 . _ -)`);
  const given = [...new Set(raw as string[])];
  for (const name of given) {
    if ((await contractKind(plan, name)) === null) throw new FactoryError("refused", `waves.start: memory-store ${plan} has no contract ${name} (${CONTRACT_DIR}/${name}/ or ${CONTRACT_DIR}/${name}.md)`);
  }
  // Each once, `core` first: named, or read from the store when it holds it.
  const names = given.filter((name) => name !== "core");
  if (given.includes("core") || (await contractKind(plan, "core")) !== null) names.unshift("core");
  return names.length === 0 ? undefined : names;
}

/** The op with its path in the store: a fact inside the contract's directory, or the contract's one document. */
async function storeOp(store: string, name: string, raw: unknown, creates: boolean): Promise<Params> {
  if (!isRecord(raw) || typeof raw.op !== "string" || !OPS.includes(raw.op)) throw new FactoryError("invalid", `contracts.apply: op must be an object whose op is one of ${OPS.join(", ")}`);
  const existing = await contractKind(store, name);
  // A contract the orchestrator writes first is the one document (`write_doc`) or a directory of facts.
  const kind = existing === null && creates ? (raw.op === "write_doc" ? "doc" : "dir") : existing;
  if (kind === null) throw new FactoryError("not_found", `memory-store ${store} has no contract ${name}`);
  const dir = `${CONTRACT_DIR}/${name}/`;
  const given = raw.path === undefined ? undefined : nonEmpty(raw.path);
  if (raw.path !== undefined && given === undefined) throw new FactoryError("invalid", "contracts.apply: op.path must be a non-empty string");
  if (kind === "doc") {
    const document = `${CONTRACT_DIR}/${name}.md`;
    if (raw.op !== "write_doc") throw new FactoryError("refused", `contracts.apply: the contract ${name} is one document, only write_doc changes it`);
    if (given !== undefined && given !== `${name}.md` && given !== document) throw new FactoryError("invalid", `contracts.apply: the contract ${name} is the one document ${document}`);
    return { ...raw, path: document };
  }
  if (given === undefined) throw new FactoryError("invalid", "contracts.apply: op.path names the fact (its path inside the contract)");
  const path = given.startsWith(dir) ? given : `${dir}${given}`;
  if (path.split("/").some((part) => part === "" || part === "." || part === "..")) throw new FactoryError("invalid", `contracts.apply: ${given} is no fact path inside the contract ${name}`);
  return { ...raw, path, ...(await factDefaults(store, name, raw, path)) };
}

/**
 * The id an update or retire needs when the path holds one fact, and the description a new fact path needs; the
 * library would overwrite an existing path's description, so it is only set on a path without facts.
 */
async function factDefaults(store: string, name: string, raw: Params, path: string): Promise<Params> {
  const needsId = (raw.op === "update" || raw.op === "retire") && raw.id === undefined;
  const needsDescription = raw.op === "add" && raw.description === undefined;
  if (!needsId && !needsDescription) return {};
  const present = await facts(store, path);
  if (needsDescription) return present.length === 0 ? { description: `Contract ${name}: ${path.slice(`${CONTRACT_DIR}/${name}/`.length)}` } : {};
  if (present.length === 0) throw new FactoryError("not_found", `contracts.apply: ${path} holds no fact to ${String(raw.op)}`);
  if (present.length > 1) {
    const choices = present.map((fact) => `${fact.id}: ${fact.text.split("\n")[0]}`).join("; ");
    throw new FactoryError("invalid", `contracts.apply: ${path} holds several facts, give op.id, one of ${choices}`);
  }
  return { id: present[0].id };
}

async function applyContract(params: Params, author: { by?: string; orchestrator?: string }, creates = false): Promise<{ changed: string[]; changes: ContractChange[]; fact?: { path: string; id: string } }> {
  const store = nonEmpty(params.store);
  const name = nonEmpty(params.name);
  if (store === undefined) throw new FactoryError("invalid", "contracts.apply needs store, the memory-store of the contract");
  if (name === undefined || !isContractName(name)) throw new FactoryError("invalid", "contracts.apply needs name, a contract name (A-Z a-z 0-9 . _ -)");
  return withContractsLock(async () => {
    const op = await storeOp(store, name, params.op, creates);
    const before = await readContract(store, name);
    const [result] = await apply(store, [op]);
    const fact = result.ok && result.id !== undefined && op.op !== "write_doc" ? { fact: { path: result.path, id: result.id } } : {};
    const after = await readContract(store, name);
    const changes = contractChanges(before, after);
    const changed = [...new Set(changes.map((change) => change.path))].sort();
    if (changes.length === 0) return { store, name, changed, changes, ...fact, notified: [], kept: [], done: [], orchestrators: [] };
    const note = contractNote(name, changes);
    const stamp = stampOf(after);
    const reported = await reportContractChange(store, name, changes, stamp, author, (record, state) => notifyTask(record, name, stamp, note, state === "running"));
    return { store, name, changed, changes, ...fact, ...reported };
  });
}

/**
 * Stores the contract's new stamp on the task's record; a running task gets `note` at once (true), any other keeps it
 * on its record for its next coder turn, as does a running one the message did not reach.
 */
async function notifyTask(found: TaskRecord, name: string, stamp: ReturnType<typeof stampOf>, note: string, running: boolean): Promise<boolean> {
  const record = await readTask(found.id);
  const contracts = { ...(record.contracts ?? {}), [name]: stamp };
  if (running) {
    await writeTask({ ...record, contracts });
    // A message that cannot go now (the task merges, another action holds it) waits on the record for its next turn.
    const sent = await messageTask(record, note).then(
      () => true,
      () => false,
    );
    if (sent) return true;
  }
  await writeTask({ ...record, contracts, contractNotes: [...(record.contractNotes ?? []), note] });
  return false;
}

/** The contract of the wave's own decisions and file ownership: `wave-` + its tag in the contract alphabet. */
export function waveContractName(tag: string): string {
  return `${WAVE_CONTRACT_PREFIX}${tag.replace(/[^A-Za-z0-9._-]/g, "-")}`;
}

/** The orchestrator's `contract_write`: `contracts.apply` on the plan's contract `name`, created if new; the wave lists it from then on. */
export async function writeWaveContract(waveId: string, plan: string, name: string, op: unknown): Promise<unknown> {
  const result = await applyContract({ store: plan, name, op }, { orchestrator: waveId }, true);
  const listing = { kind: "contract" as const, name, paths: result.changed, changes: result.changes, done: [], orchestrator: waveId };
  await appendWaveEvents(waveId, (fold) => ((fold.contracts ?? []).includes(name) ? null : [listing]));
  return result;
}

/** The architect's `contract_write`: `contracts.apply` on the plan's contract `name`, created if new; no wave lists it. */
export async function writePlanContract(store: string, name: string, op: unknown): Promise<unknown> {
  return applyContract({ store, name, op }, {}, true);
}

export const CONTRACT_HANDLERS = {
  "contracts.apply": (params, { origin }) => applyContract(params, origin === undefined ? {} : { by: origin }),
} satisfies Record<string, Handler>;
