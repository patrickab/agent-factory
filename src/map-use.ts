/**
 * The map-use log of a plan: one line per map delivery (launch contexts), read (`map_read`) and write (`map_write`).
 * - Writers: the map tools and the launch contexts, through `recordMapUse`; reader: `plans.report`'s map section
 * - File: `<memoryStoreRoot()>/<plan>/run/map-use.jsonl`, one item per use, `by` = the role (as `tool-failures.ts`)
 * - A standalone task or a plan without a store folder records nothing
 */
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { choice, line, Log, record } from "memory-store";
import type { Overview } from "repo-map";
import type { AgentRole } from "./role-settings.ts";
import { memoryStoreRoot } from "./store.ts";

/** Of a directory's overview at the moment of use: none = the directory has no overview. */
export type OverviewState = "current" | "stale" | "none";
export function overviewState(overview: Overview | null): OverviewState {
  if (overview === null) return "none";
  return overview.stale.length === 0 ? "current" : "stale";
}

export type MapUse =
  | { kind: "delivered" | "read"; role: AgentRole; session: string; directory: string; overview: OverviewState }
  | { kind: "write"; role: AgentRole; session: string; author: string; directory: string; outcome: "confirm" | "replace" | "refused" };
export type MapUseEntry = MapUse & { at: string };

const mapUseRecord = record("map-use", {
  describe: "One delivery, read or write of the repository map by an agent",
  fields: {
    kind: choice(["delivered", "read", "write"], { required: true }),
    session: line(),
    directory: line(),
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
    const base = { at: item.at, role: item.by as AgentRole, session: item.session, directory: item.directory };
    if (item.kind === "write") return { ...base, kind: "write", author: item.author, outcome: item.outcome as "confirm" | "replace" | "refused" };
    return { ...base, kind: item.kind as "delivered" | "read", overview: item.overview as OverviewState };
  });
}
