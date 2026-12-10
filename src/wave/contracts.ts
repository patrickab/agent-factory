/**
 * Contracts: memory-store facts a wave's tasks work by (`<store>/run/contract/<name>/<fact>`, or one document
 * `<store>/run/contract/<name>.md`), the store being the wave's `plan`, read through src/base/store.ts.
 * - A task's record keeps a stamp (sha256) per fact; `contractCheck` before a coder turn notes every fact whose hash
 *   differs (a direct edit of the store) besides the notes `contracts.apply` left, and reports it for the done tasks
 *   of the waves listing the contract like `contracts.apply` does (`reportContractChange`)
 * - `reportContractChange` logs a `contract` event on every open wave listing the contract, with its author (`by`: a Pi
 *   session, `orchestrator`: the writing orchestrator's wave); that event is what reaches the wave's orchestrator (`untoldContractChanges`).
 *   An orchestrated wave's tasks only get the new stamp silently: its orchestrator passes the change on to those it affects.
 *   A wave declared with tasks has its started tasks told directly
 * - `contractChanges` finds the changed parts by a line diff of each fact's text; a coder's note holds only those.
 *   A change that only adds reports no done tasks, so it makes no supervisor notice
 * - `withContractsLock` around an apply and every check, so a change is announced once
 * - `contracts.apply` (`applyContract`) and the orchestrator's and architect's `contract_write` (`writeWaveContract`,
 *   `writePlanContract`): one memory-store op on one fact; a contract the store lacks is created. An orchestrator's
 *   write carries its wave as `orchestrator`, so the change reaches every other orchestrator listing it, never the writer
 * - Imports only Bun, `node:` and plain plugin modules: the task runner loads it
 */
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { nonEmpty } from "../actions/action.ts";
import { messageTask } from "../task/launch.ts";
import { factoryHome } from "../base/settings.ts";
import { apply, facts, ls, memoryStoreRoot } from "../base/store.ts";
import { withLock } from "../base/lock.ts";
import { errorText, FactoryError, isRecord } from "../base/util.ts";
import { lastFactoryState } from "../task/runner.ts";
import { listTasks, readTask, tasksById, writeTask, type ContractStamp, type TaskRecord } from "../task/tasks.ts";
import type { ContractRef } from "../task/task-shape.ts";
import { appendWaveEvent, appendWaveEvents, listWaves, pokeWave } from "./wave-store.ts";

export const CONTRACT_DIR = "run/contract";
export const WAVE_CONTRACT_PREFIX = "wave-";
const CONTRACT_NAME = /^[A-Za-z0-9._-]+$/;
const LOCK_WAIT_MS = 30_000;

/** A contract's facts: path in the store -> text. */
export type ContractFacts = Map<string, string>;

/** One decision of a wave's contract fact `decisions`, with the reason a later reader needs not to undo it. */
export type WaveDecision = { decision: string; reason: string };

const DECISION_MARK = "- ";
const REASON_MARK = "\n  Why: ";

/** The text of a wave contract's `decisions` fact: `- <decision>` then `  Why: <reason>` per entry. */
export function decisionsFactText(entries: readonly WaveDecision[]): string {
  const multilineEntry = entries.find(({ decision, reason }) => `${decision}${reason}`.includes("\n"));
  if (multilineEntry) throw new Error(`A decision and its reason are one line each, got a line break in: ${multilineEntry.decision}`);
  return entries.map(({ decision, reason }) => `${DECISION_MARK}${decision}${REASON_MARK}${reason}`).join("\n");
}

/** The decision texts of a `decisions` fact written by `decisionsFactText`, without their reasons. */
export function decisionsOfFact(text: string): string[] {
  const entries = `\n${text}`.split(`\n${DECISION_MARK}`).slice(1);
  return entries.map((entry) => entry.split(REASON_MARK)[0]!);
}

export function isContractName(name: string): boolean {
  return CONTRACT_NAME.test(name) && name !== "." && name !== "..";
}

function contractDir(name: string): string {
  return `${CONTRACT_DIR}/${name}`;
}

function contractDocument(name: string): string {
  return `${CONTRACT_DIR}/${name}.md`;
}

/** Whether the contract `name` is a directory of facts, one document, or does not exist (null). */
export async function contractKind(store: string, name: string): Promise<"facts" | "document" | null> {
  if ((await ls(store, contractDir(name))) !== null) return "facts";
  return (await readDocument(store, contractDocument(name))) === null ? null : "document";
}

/** The text of the document `path` in `store`, read from its file since memory-store exports no document read; null when missing. */
async function readDocument(store: string, path: string): Promise<string | null> {
  try {
    return await readFile(join(memoryStoreRoot(), store, path), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

/**
 * The text of a contract's fact `path` as memory-store's read renders it, since task records stamp it (`stampOf`):
 * a document's text, or a memory's facts newest first as `- <text>` (`- [<id>] <text>` with `withIds`).
 */
async function readFactText(store: string, path: string, withIds: boolean): Promise<string | null> {
  if (path.endsWith(".md")) return (await readDocument(store, path))?.trim() ?? null;
  const lines = (await facts(store, path)).map((fact) => (withIds ? `- [${fact.id}] ${fact.text}` : `- ${fact.text}`));
  return lines.length === 0 ? "(no facts)" : lines.join("\n").trim();
}

/** The facts of the contract `name` (path -> text); an empty map when it does not exist, an error when it cannot be read. */
export async function readContract(store: string, name: string, withIds = false): Promise<ContractFacts> {
  const paths: string[] = [];
  const walk = async (dir: string): Promise<boolean> => {
    const listed = await ls(store, dir);
    if (listed === null) return false;
    paths.push(...listed.facts);
    for (const sub of listed.dirs) await walk(sub);
    return true;
  };
  const contract = new Map<string, string>();
  let path = contractDir(name);
  try {
    if (!(await walk(path))) paths.push(contractDocument(name));
    for (path of paths) {
      const text = await readFactText(store, path, withIds);
      if (text !== null) contract.set(path, text);
    }
  } catch (error) {
    throw new Error(`memory-store ${store}: contract ${name} cannot be read at ${path}: ${errorText(error)}`);
  }
  return contract;
}

function sha256(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

export function stampOf(facts: ContractFacts): ContractStamp {
  const sorted = [...facts.entries()].sort(([a], [b]) => a.localeCompare(b));
  return { hash: sha256(JSON.stringify(sorted)), facts: Object.fromEntries(sorted.map(([path, text]) => [path, sha256(text)])) };
}

/**
 * The plan's contracts by name, then the wave contracts by name: a wave's own contract changes during the wave, and
 * name order renders the same bytes for the same contracts (the prompt cache).
 */
export function contractsByStability(names: readonly string[]): string[] {
  const byName = (a: string, b: string) => a.localeCompare(b);
  const isWaveContract = (name: string) => name.startsWith(WAVE_CONTRACT_PREFIX);
  const planContracts = names.filter((name) => !isWaveContract(name)).sort(byName);
  const waveContracts = names.filter(isWaveContract).sort(byName);
  return [...planContracts, ...waveContracts];
}

/** The contracts part of a coder's first message: the referenced facts in full, the wave's other contracts with their read command. */
export function contractsPrefix(store: string, contracts: ReadonlyMap<string, ContractFacts>, refs: readonly ContractRef[]): string {
  const referencedNames = contractsByStability([...new Set(refs.map((ref) => ref.name))]);
  const referencedSections = referencedNames.map((name) => {
    const facts = contracts.get(name);
    if (facts === undefined) return `### ${name} (missing from memory-store ${store})`;
    const namesWholeContract = refs.some((ref) => ref.name === name && ref.fact === undefined);
    const factPaths = namesWholeContract ? [...facts.keys()].sort() : [...new Set(refs.filter((ref) => ref.name === name).map((ref) => `${contractDir(name)}/${ref.fact}`))].sort();
    const factSections = factPaths.map((path) => (facts.has(path) ? `#### ${path}\n\n${facts.get(path)}` : `#### ${path} (missing from the contract)`));
    return [`### ${name}`, ...factSections].join("\n\n");
  });
  const unreferenced = contractsByStability([...contracts.keys()].filter((name) => !referencedNames.includes(name)));
  const readCommands = unreferenced.map((name) => `- ${name}: memory-store read ${store} ${[...contracts.get(name)!.keys()].sort().join(" ")}`);
  const readList = readCommands.length === 0 ? [] : [["Not in this message, read each before you start:", ...readCommands].join("\n")];
  const heading = `## Your contracts (memory-store ${store})\nThey win over the task below. A change to them reaches you as a follow-up.`;
  return [heading, ...referencedSections, ...readList].join("\n\n");
}

/** What a task's launch needs of its contracts: the prefix of its first message and a stamp per contract read. */
export async function contractsForLaunch(store: string, names: readonly string[], refs: readonly ContractRef[]): Promise<{ prefix: string; stamps: Record<string, ContractStamp> }> {
  const contracts = new Map<string, ContractFacts>();
  for (const name of names) {
    const facts = await readContract(store, name);
    if (facts.size === 0) throw new Error(`the contract ${name} is not in memory-store ${store}`);
    contracts.set(name, facts);
  }
  // A referenced contract that does not exist is named as missing: a throw here would block the whole wave.
  for (const name of new Set(refs.map((ref) => ref.name))) {
    if (contracts.has(name) || !isContractName(name)) continue;
    const facts = await readContract(store, name);
    if (facts.size > 0) contracts.set(name, facts);
  }
  return { prefix: contractsPrefix(store, contracts, refs), stamps: Object.fromEntries([...contracts.entries()].map(([name, facts]) => [name, stampOf(facts)])) };
}

/** One changed part of a contract: a whole fact or document, or the lines of it that differ. */
export type ContractChange = {
  /** The fact's or document's path in the store. */
  path: string;
  /** The markdown heading the part stands under, without its `#` marks; absent when no heading stands above it. */
  section?: string;
  /** The text replaced. null: none, the part is an addition. undefined: not known (a direct edit of the store). */
  old: string | null | undefined;
  /** The new text. null: the part is gone. */
  new: string | null;
};

export function contractNote(name: string, changes: readonly ContractChange[]): string {
  return changesNote(`Your contract ${name} changed, follow the new text of the parts below (the rest is unchanged):`, changes);
}

/** The changed parts, each with its old and new text, under `firstLine`. */
export function changesNote(firstLine: string, changes: readonly ContractChange[]): string {
  const parts = changes.map((change) => {
    const where = change.section === undefined ? change.path : `${change.path} (under "${change.section}")`;
    const old = change.old === undefined ? "(not known: the store was edited directly)" : (change.old ?? "(none, added)");
    return `- ${where}\n  old:\n${indent(old)}\n  new:\n${indent(change.new ?? "(removed)")}`;
  });
  return [firstLine, ...parts].join("\n");
}

function indent(text: string): string {
  return text.split("\n").map((line) => `    ${line}`).join("\n");
}

const HEADING = /^#{1,6} (.+)$/;

/** The parts that differ between `before` and `after`: whole facts added or gone, else runs of a line diff. */
export function contractChanges(before: ContractFacts, after: ContractFacts): ContractChange[] {
  const paths = [...new Set([...before.keys(), ...after.keys()])].sort();
  return paths.flatMap((path): ContractChange[] => {
    const old = before.get(path);
    const now = after.get(path);
    if (old === now) return [];
    if (old === undefined || now === undefined) return [{ path, old: old ?? null, new: now ?? null }];
    return lineChanges(path, old.split("\n"), now.split("\n"));
  });
}

/** One change per run of adjacent removed and inserted lines of an LCS line diff. */
function lineChanges(path: string, oldLines: string[], newLines: string[]): ContractChange[] {
  // common[i][j]: length of the LCS of oldLines[i..] and newLines[j..]
  const common = Array.from({ length: oldLines.length + 1 }, () => new Array<number>(newLines.length + 1).fill(0));
  for (let i = oldLines.length - 1; i >= 0; i--) {
    for (let j = newLines.length - 1; j >= 0; j--) {
      common[i]![j] = oldLines[i] === newLines[j] ? common[i + 1]![j + 1]! + 1 : Math.max(common[i + 1]![j]!, common[i]![j + 1]!);
    }
  }
  const changes: ContractChange[] = [];
  let removed: string[] = [];
  let inserted: string[] = [];
  let runStart = 0;
  const flush = (): void => {
    if (removed.length + inserted.length > 0) {
      const firstText = inserted.findIndex((line) => line.trim() !== "");
      const section = sectionAt(newLines, runStart + Math.max(firstText, 0), firstText >= 0);
      changes.push({ path, ...(section === undefined ? {} : { section }), old: removed.length === 0 ? null : removed.join("\n"), new: inserted.length === 0 ? null : inserted.join("\n") });
    }
    removed = [];
    inserted = [];
  };
  let i = 0;
  let j = 0;
  while (i < oldLines.length || j < newLines.length) {
    if (i < oldLines.length && j < newLines.length && oldLines[i] === newLines[j]) {
      flush();
      i++;
      j++;
      runStart = j;
    } else if (j < newLines.length && (i === oldLines.length || common[i]![j + 1]! >= common[i + 1]![j]!)) {
      inserted.push(newLines[j++]!);
    } else {
      removed.push(oldLines[i++]!);
    }
  }
  flush();
  return changes;
}

/** The last heading at or above line `index` of `lines` (`inclusive`), or above it. */
function sectionAt(lines: string[], index: number, inclusive: boolean): string | undefined {
  for (let k = inclusive ? index : index - 1; k >= 0; k--) {
    const heading = HEADING.exec(lines[k] ?? "");
    if (heading !== null) return heading[1]!.trim();
  }
  return undefined;
}

/** Whether every change only adds text (a change whose old text is not known is no addition). */
export function onlyAdds(changes: readonly ContractChange[]): boolean {
  return changes.every((change) => change.old === null);
}

/** Runs `act` holding the contracts lock (waits for another holder up to `LOCK_WAIT_MS`). */
export async function withContractsLock<T>(act: () => Promise<T>): Promise<T> {
  return withLock(join(factoryHome(), "contracts.lock"), "the contracts lock is held by another factory process", LOCK_WAIT_MS, act);
}

type Listed = { wave: string; tag: string; key: string; task: string };
type ToldOrchestrator = { wave: string; tag: string };

/**
 * Logs a changed contract on every open wave of `store` listing it.
 * - An orchestrated wave: its tasks' records get `stamp` silently, its orchestrator reads the event at its next turn
 *   (listed in `orchestrators` and poked when building, unless it wrote the change)
 * - A wave declared with tasks: `done` tasks are reported unless the change only adds, another started one not
 *   cancelled goes to `tell` (true: notified, false: kept)
 */
export async function reportContractChange(
  store: string,
  name: string,
  changes: ContractChange[],
  stamp: ContractStamp,
  author: { by?: string; orchestrator?: string },
  tell: (record: TaskRecord, state: string) => Promise<boolean>,
): Promise<{ notified: Listed[]; kept: Listed[]; done: Listed[]; orchestrators: ToldOrchestrator[] }> {
  const answer = { notified: [] as Listed[], kept: [] as Listed[], done: [] as Listed[], orchestrators: [] as ToldOrchestrator[] };
  const records = await tasksById();
  const paths = [...new Set(changes.map((change) => change.path))].sort();
  const reportsDone = !onlyAdds(changes);
  for (const file of await listWaves()) {
    const fold = file.fold;
    if (fold.plan !== store || !(fold.contracts ?? []).includes(name) || fold.stage === "merged" || fold.stage === "cancelled") continue;
    const isOrchestrated = fold.goal !== undefined;
    const done: string[] = [];
    for (const task of fold.tasks) {
      // A task launched before its `task` event (its runner writes it next, or adopts the record) has its record already.
      const record = records.get(task.id);
      if (record === undefined) continue;
      if (isOrchestrated) {
        // The stamp keeps the coder's contractCheck from reporting the change again as a direct edit.
        const fresh = await readTask(record.id);
        await writeTask({ ...fresh, contracts: { ...(fresh.contracts ?? {}), [name]: stamp } });
        continue;
      }
      const state = (await lastFactoryState(record.sessionDir, record.sessionId))?.state;
      const listed = { wave: fold.id, tag: fold.tag, key: task.key, task: record.id };
      if (state === "done") {
        if (!reportsDone) continue;
        done.push(task.key);
        answer.done.push(listed);
      } else if (state !== undefined && state !== "cancelled") {
        answer[(await tell(record, state)) ? "notified" : "kept"].push(listed);
      }
    }
    await appendWaveEvent(fold.id, { kind: "contract", name, paths, changes, done, ...author });
    if (!isOrchestrated || author.orchestrator === fold.id) continue;
    answer.orchestrators.push({ wave: fold.id, tag: fold.tag });
    // The poke starts the building wave's relay turn at once; a failed one waits for its next step.
    if (fold.stage === "building") await pokeWave(fold.id).catch(() => undefined);
  }
  return answer;
}

/**
 * The task runner's look before a coder turn of the task in session `sessionId`: the follow-ups left on its record and
 * one per contract whose stamp differs from the store's now (the facts that differ, their old text not known). Stores
 * the new stamps and clears the notes. Null when nothing changed or the task has no contracts.
 */
export async function contractCheck(sessionId: string): Promise<string | null> {
  const found = (await listTasks()).find((task) => task.sessionId === sessionId);
  if (found === undefined || (found.contracts === undefined && found.contractNotes === undefined)) return null;
  return withContractsLock(async () => {
    const record: TaskRecord = await readTask(found.id);
    const notes = [...(record.contractNotes ?? [])];
    const stamps = { ...(record.contracts ?? {}) };
    if (record.plan !== null) {
      for (const [name, stamp] of Object.entries(stamps)) {
        const facts = await readContract(record.plan, name);
        const now = stampOf(facts);
        if (now.hash === stamp.hash) continue;
        const paths = [...new Set([...Object.keys(stamp.facts), ...Object.keys(now.facts)])].sort();
        const changes: ContractChange[] = paths.filter((path) => stamp.facts[path] !== now.facts[path]).map((path) => ({ path, old: undefined, new: facts.get(path) ?? null }));
        notes.push(contractNote(name, changes));
        stamps[name] = now;
        const note = notes[notes.length - 1] as string;
        // The other started tasks of waves declared with tasks get the new stamp and the note now, so the edit is reported once, not once per task.
        await reportContractChange(record.plan, name, changes, now, {}, async (other) => {
          if (other.id === record.id) return false;
          const fresh = await readTask(other.id);
          await writeTask({ ...fresh, contracts: { ...(fresh.contracts ?? {}), [name]: now }, contractNotes: [...(fresh.contractNotes ?? []), note] });
          return false;
        });
      }
    }
    if (notes.length === 0) return null;
    const { contractNotes: _notes, ...rest } = record;
    await writeTask({ ...rest, ...(record.contracts === undefined ? {} : { contracts: stamps }) });
    return notes.join("\n\n");
  });
}

const OPS = ["add", "update", "retire", "write_doc"];

/** What `contracts.apply` answers: the changed parts, the fact an op added or edited, and who was told. */
export type AppliedContract = {
  plan: string;
  name: string;
  changed: string[];
  changes: ContractChange[];
  fact?: { path: string; id: string };
  notified: Listed[];
  kept: Listed[];
  done: Listed[];
  orchestrators: ToldOrchestrator[];
};

/**
 * The contracts of a wave declared with `contracts` (undefined: none, nothing is read). `core` comes first when the store
 * holds it. Throws `invalid` for a bad name or no `plan`, `refused` for an unknown contract.
 */
export async function waveContracts(plan: string | undefined, raw: string[] | undefined): Promise<string[] | undefined> {
  if (raw === undefined) return undefined;
  if (plan === undefined) throw new FactoryError("refused", "waves.start: contracts need plan, the memory-store that holds them");
  const bad = raw.find((name) => !isContractName(name));
  if (bad !== undefined) throw new FactoryError("invalid", `waves.start: ${JSON.stringify(bad)} is no contract name (A-Z a-z 0-9 . _ -)`);
  const given = [...new Set(raw)];
  for (const name of given) {
    if ((await contractKind(plan, name)) === null) throw new FactoryError("refused", `waves.start: memory-store ${plan} has no contract ${name} (${CONTRACT_DIR}/${name}/ or ${CONTRACT_DIR}/${name}.md)`);
  }
  // Each once, `core` first: named, or read from the store when it holds it.
  const names = given.filter((name) => name !== "core");
  if (given.includes("core") || (await contractKind(plan, "core")) !== null) names.unshift("core");
  return names.length === 0 ? undefined : names;
}

/** The op with its path in the store: a fact inside the contract's directory, or the contract's one document. */
async function storeOp(store: string, name: string, raw: unknown): Promise<Record<string, unknown>> {
  if (!isRecord(raw) || typeof raw.op !== "string" || !OPS.includes(raw.op)) throw new FactoryError("invalid", `contracts.apply: op must be an object whose op is one of ${OPS.join(", ")}`);
  const existing = await contractKind(store, name);
  // A new contract is the one document (`write_doc`) or a directory of facts.
  const kind = existing ?? (raw.op === "write_doc" ? "document" : "facts");
  const dir = `${CONTRACT_DIR}/${name}/`;
  const given = raw.path === undefined ? undefined : nonEmpty(raw.path);
  if (raw.path !== undefined && given === undefined) throw new FactoryError("invalid", "contracts.apply: op.path must be a non-empty string");
  if (kind === "document") {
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
async function factDefaults(store: string, name: string, raw: Record<string, unknown>, path: string): Promise<Record<string, unknown>> {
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

/**
 * `contracts.apply`: one memory-store op on one fact of the contract `name` of the store `plan`, under the contracts
 * lock; a contract the store lacks is created. The waves listing it are told (`reportContractChange`).
 */
export async function applyContract(plan: string, name: string, op: unknown, author: { by?: string; orchestrator?: string }): Promise<AppliedContract> {
  if (nonEmpty(plan) === undefined) throw new FactoryError("invalid", "contracts.apply needs plan, the plan store of the contract");
  if (!isContractName(name)) throw new FactoryError("invalid", "contracts.apply needs name, a contract name (A-Z a-z 0-9 . _ -)");
  return withContractsLock(async () => {
    const storeChange = await storeOp(plan, name, op);
    const before = await readContract(plan, name);
    const [result] = await apply(plan, [storeChange]);
    const fact = result.ok && result.id !== undefined && storeChange.op !== "write_doc" ? { fact: { path: result.path, id: result.id } } : {};
    const after = await readContract(plan, name);
    const changes = contractChanges(before, after);
    const changed = [...new Set(changes.map((change) => change.path))].sort();
    if (changes.length === 0) return { plan, name, changed, changes, ...fact, notified: [], kept: [], done: [], orchestrators: [] };
    const note = contractNote(name, changes);
    const stamp = stampOf(after);
    const reported = await reportContractChange(plan, name, changes, stamp, author, (record, state) => notifyTask(record, name, stamp, note, state === "running"));
    return { plan, name, changed, changes, ...fact, ...reported };
  });
}

/**
 * Stores the contract's new stamp on the task's record; a running task gets `note` at once (true), any other keeps it
 * on its record for its next coder turn, as does a running one the message did not reach.
 */
async function notifyTask(found: TaskRecord, name: string, stamp: ContractStamp, note: string, running: boolean): Promise<boolean> {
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
export async function writeWaveContract(waveId: string, plan: string, name: string, op: unknown): Promise<AppliedContract> {
  const result = await applyContract(plan, name, op, { orchestrator: waveId });
  const listing = { kind: "contract" as const, name, paths: result.changed, changes: result.changes, done: [], orchestrator: waveId };
  await appendWaveEvents(waveId, (fold) => ((fold.contracts ?? []).includes(name) ? null : [listing]));
  return result;
}

/** The architect's `contract_write`: `contracts.apply` on the plan's contract `name`, created if new; no wave lists it. */
export async function writePlanContract(plan: string, name: string, op: unknown): Promise<AppliedContract> {
  return applyContract(plan, name, op, {});
}
