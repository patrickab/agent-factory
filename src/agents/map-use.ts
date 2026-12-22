/**
 * The map-use log of a plan: one line per map delivery (launch contexts), read (`map_read`) and write (`map_write`).
 * - A `note` line per file note write, per confirmed path and per refused path: no number of the map section counts it
 * - Writers: the map tools and the launch contexts, through `recordMapUse`; reader: `plans.report`'s map section
 * - File: `<memoryStoreRoot()>/<plan>/run/map-use.jsonl`, one item per use, `by` = the role (as `tool-failures.ts`)
 * - The plan's map section is kept as `run/map-report.json` (`MapReport`), so views read it without replaying the log
 * - A standalone task or a plan without a store folder records nothing
 */
import { existsSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { choice, line, Log, record } from "memory-store";
import type { DirectoryState, Overview } from "memory-store/repo-map";
import type { AgentRole } from "./agent-roles.ts";
import { memoryStoreRoot } from "../base/store.ts";
import { ifMissing, writeAtomic } from "../base/util.ts";

/** Of a directory's overview at the moment of use: none = the directory has no overview. */
export type OverviewState = "current" | "stale" | "none";
export function overviewState(overview: Overview | null): OverviewState {
  if (overview === null) return "none";
  return overview.stale.length === 0 ? "current" : "stale";
}

/** A map view's `DirectoryState` as this log records it. */
export function directoryOverviewState(state: DirectoryState): OverviewState {
  return state === "unexplored" ? "none" : state;
}

export type NoteOutcome = "write" | "confirm" | "refused";

export type MapUse =
  | { kind: "delivered" | "read"; role: AgentRole; session: string; directory: string; overview: OverviewState }
  | { kind: "write"; role: AgentRole; session: string; author: string; directory: string; outcome: "confirm" | "replace" | "refused" }
  | { kind: "note"; role: AgentRole; session: string; author: string; path: string; outcome: NoteOutcome };
export type MapUseEntry = MapUse & { at: string };

const mapUseRecord = record("map-use", {
  describe: "One delivery, read or write of the repository map by an agent",
  fields: {
    kind: choice(["delivered", "read", "write", "note"], { required: true }),
    session: line(),
    directory: line(),
    path: line(),
    overview: line(),
    author: line(),
    outcome: line(),
  },
});

const mapUseLog = (plan: string) => new Log(mapUseRecord, join(memoryStoreRoot(), plan, "run", "map-use.jsonl"), {});

/** Append `uses` to `plan`'s log, one append per role; nothing without a plan or its store folder. */
export async function recordMapUse(plan: string | null, uses: readonly MapUse[]): Promise<void> {
  if (plan === null || uses.length === 0 || !existsSync(join(memoryStoreRoot(), plan))) return;
  const log = mapUseLog(plan);
  await mkdir(dirname(log.file), { recursive: true });
  const usesByRole = Map.groupBy(uses, (use) => use.role);
  for (const [role, roleUses] of usesByRole) {
    const changes = roleUses.map(({ role: _role, ...fields }) => ({ op: "add" as const, data: fields }));
    await log.appendWith(() => changes, role);
  }
}

/** The uses of `plan`, oldest first. */
export async function readMapUse(plan: string): Promise<MapUseEntry[]> {
  const log = mapUseLog(plan);
  if (!existsSync(log.file)) return [];
  const items = await log.query(() => true);
  return items.map((item): MapUseEntry => {
    const by = { at: item.at, role: item.by as AgentRole, session: item.session };
    if (item.kind === "note") return { ...by, kind: "note", author: item.author, path: item.path, outcome: item.outcome as NoteOutcome };
    const base = { ...by, directory: item.directory };
    if (item.kind === "write") return { ...base, kind: "write", author: item.author, outcome: item.outcome as "confirm" | "replace" | "refused" };
    return { ...base, kind: item.kind as "delivered" | "read", overview: item.overview as OverviewState };
  });
}

/** The plan's use of the repository map (contract plans-report). */
export type MapReport = {
  pagesDelivered: number;
  pagesCurrent: number;
  confirms: number;
  replacements: number;
  refusedWrites: number;
  pagesCited: number;
  orchestratorReadsBeforeFirstTask: { wave: string; reads: number }[];
};

const mapReportFile = (store: string) => join(memoryStoreRoot(), store, "run", "map-report.json");

/** The map report last written for `store`; null before any. */
export async function readMapReport(store: string): Promise<MapReport | null> {
  const text = await ifMissing(readFile(mapReportFile(store), "utf8"), null);
  return text === null ? null : (JSON.parse(text) as MapReport);
}

export async function writeMapReport(store: string, report: MapReport): Promise<void> {
  await writeAtomic(mapReportFile(store), JSON.stringify(report));
}
