#!/usr/bin/env bun
/**
 * One-time script: rewrites every record written before agent launches were recorded to the `AgentLaunch` formats.
 * - Task session `factory-task` entries and task records' `start` text: `settings.models`/`settings.thinking` -> `agents`
 * - Wave logs: `model` of `review`/`task_review` events -> `agent`; an orchestrated wave whose orchestrator has a
 *   session gets one `orchestrator_launch` event
 * - Planner and architect logs: one `launch` event per turn without one
 * - Scout logs: the item's `model` -> `tier`, `model`, `thinking`
 * Tiers resolve from each record's repository's current settings; a record whose repository is gone is reported and
 * skipped. A second run changes nothing. The supervisor runs it once at the deploy, then deletes it.
 */
import { existsSync } from "node:fs";
import { readdir, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { appendArchitectEvent, architectDir, readArchitectLog } from "../src/architect.ts";
import { readPlan } from "../src/feature-plans.ts";
import { orchestratorHome } from "../src/orchestrator.ts";
import { appendPlannerEvent, plannerDir, plannersRoot, readPlannerLog } from "../src/planner.ts";
import { scoutDirs } from "../src/scouts.ts";
import { loadSettings, resolveSettings, roleTier, TASK_TIERS, TIERS, type ModelRole, type ModelSettings, type StoredSettings, type Tier } from "../src/settings.ts";
import type { AgentLaunch, StartPayload } from "../src/state.ts";
import { listTasks, writeTask, type TaskRecord } from "../src/tasks.ts";
import { ifMissing, jsonLines, writeAtomic } from "../src/util.ts";
import { wavePath } from "../src/wave-poke.ts";
import { appendWaveEvents, DEFAULT_THINKING, listWaves, readWave, type ThinkingLevel } from "../src/waves.ts";

const START_PREFIX = "/factory start ";

type OldSettings = { models?: { coder?: string; reviewer?: string }; thinking?: ThinkingLevel } & Record<string, unknown>;

/** What the run did to one format. */
class Tally {
  rewritten = 0;
  converted = 0;
  readonly skipped: string[] = [];
  constructor(readonly format: string) {}

  line(): string {
    const skips = this.skipped.length === 0 ? "" : `; skipped ${this.skipped.length}: ${this.skipped.join("; ")}`;
    return `${this.format}: rewritten ${this.rewritten}, already converted ${this.converted}${skips}`;
  }
}

class RepositoryGone extends Error {}

const settingsCache = new Map<string, ModelSettings>();

/** The repository's current resolved settings; throws `RepositoryGone` when its checkout no longer exists. */
async function repoSettings(repo: string): Promise<ModelSettings> {
  if (!existsSync(repo)) throw new RepositoryGone(`repository ${repo} is gone`);
  const cached = settingsCache.get(repo);
  if (cached) return cached;
  const resolved = resolveSettings([await loadSettings(repo)]);
  settingsCache.set(repo, resolved);
  return resolved;
}

/** The role's tier when its model is `model`, else the first tier among `candidates` with that model, else the role's tier. */
function launchOf(settings: ModelSettings, role: ModelRole, model: string | null | undefined, thinking: ThinkingLevel | null, candidates: readonly Tier[] = TIERS): AgentLaunch {
  const ownTier = roleTier(settings, role);
  const matching = [ownTier, ...candidates].find((tier) => settings.models[tier] === model);
  const tier = matching ?? ownTier;
  return { tier, model: model ?? settings.models[tier], thinking };
}

function taskAgents(settings: ModelSettings, record: TaskRecord, old: OldSettings): StartPayload["agents"] {
  const coderCandidates = [...settings.roles.coder, ...TASK_TIERS[record.role ?? "coder"]];
  return {
    coder: launchOf(settings, "coder", old.models?.coder, old.thinking ?? null, coderCandidates),
    reviewer: launchOf(settings, "reviewer", old.models?.reviewer, null),
  };
}

/** The payload in the new shape, or null when it already is. */
function convertedPayload(settings: ModelSettings, record: TaskRecord, payload: Record<string, unknown>): Record<string, unknown> | null {
  if ("agents" in payload) return null;
  const { models: _models, thinking: _thinking, ...kept } = payload.settings as OldSettings;
  return { ...payload, settings: kept, agents: taskAgents(settings, record, payload.settings as OldSettings) };
}

/** Rewrites `file` line by line; `convert` returns the new line or null to keep it. True when the file changed. */
async function rewriteLines(file: string, convert: (line: string) => Promise<string | null> | string | null): Promise<boolean> {
  const lines = (await readFile(file, "utf8")).split("\n");
  let changed = false;
  for (const [index, line] of lines.entries()) {
    if (line === "") continue;
    const replaced = await convert(line);
    if (replaced === null) continue;
    lines[index] = replaced;
    changed = true;
  }
  if (changed) await writeAtomic(file, lines.join("\n"));
  return changed;
}

/** A log of the record primitive: its cached state would still hold the old fields. */
async function dropLogCache(logFile: string): Promise<void> {
  await rm(`${logFile.slice(0, -".jsonl".length)}.state.json`, { force: true });
}

async function migrateTasks(sessions: Tally, records: Tally): Promise<void> {
  for (const record of await listTasks()) {
    let settings: ModelSettings;
    try {
      settings = await repoSettings(record.repo);
    } catch (error) {
      if (!(error instanceof RepositoryGone)) throw error;
      records.skipped.push(`task ${record.id}: ${error.message}`);
      sessions.skipped.push(`task ${record.id}: ${error.message}`);
      continue;
    }
    const payload = convertedPayload(settings, record, JSON.parse(record.start.slice(START_PREFIX.length)));
    if (payload === null) records.converted++;
    else {
      await writeTask({ ...record, start: START_PREFIX + JSON.stringify(payload) });
      records.rewritten++;
    }
    const files = (await ifMissing(readdir(record.sessionDir), [])).filter((name) => name.endsWith(".jsonl") && name.includes(record.sessionId));
    for (const name of files) {
      const changed = await rewriteLines(join(record.sessionDir, name), (line) => {
        const entry = JSON.parse(line) as { type?: string; customType?: string; data?: Record<string, unknown> };
        if (entry.type !== "custom" || entry.customType !== "factory-task" || !entry.data) return null;
        const data = convertedPayload(settings, record, entry.data);
        return data === null ? null : JSON.stringify({ ...entry, data });
      });
      if (changed) sessions.rewritten++;
      else sessions.converted++;
    }
  }
}

async function hasOrchestratorSession(waveId: string): Promise<boolean> {
  const { dir } = orchestratorHome(waveId);
  return (await ifMissing(readdir(dir), [])).some((name) => name.endsWith(".jsonl"));
}

async function migrateWaves(reviews: Tally, orchestrators: Tally): Promise<void> {
  for (const { declaration } of await listWaves()) {
    const { id, repo } = declaration;
    let settings: ModelSettings;
    try {
      settings = await repoSettings(repo);
    } catch (error) {
      if (!(error instanceof RepositoryGone)) throw error;
      reviews.skipped.push(`wave ${id.slice(0, 8)}: ${error.message}`);
      orchestrators.skipped.push(`wave ${id.slice(0, 8)}: ${error.message}`);
      continue;
    }
    const logFile = wavePath(id);
    const changed = await rewriteLines(logFile, (line) => {
      const action = JSON.parse(line) as { data?: { kind?: string; model?: string | null; agent?: AgentLaunch } };
      const event = action.data;
      if (event?.kind !== "review" && event?.kind !== "task_review") return null;
      if (event.agent !== undefined) return null;
      const { model, ...rest } = event;
      return JSON.stringify({ ...action, data: { ...rest, agent: launchOf(settings, "reviewer", model, null) } });
    });
    if (changed) {
      await dropLogCache(logFile);
      reviews.rewritten++;
    } else reviews.converted++;

    const wave = await readWave(id);
    const isOrchestrated = wave.declaration.goal !== undefined;
    if (!isOrchestrated || !(await hasOrchestratorSession(id))) continue;
    if (wave.events.some((event) => event.kind === "orchestrator_launch")) {
      orchestrators.converted++;
      continue;
    }
    const agent = launchOf(settings, "orchestrator", null, wave.fold.thinking ?? DEFAULT_THINKING);
    await appendWaveEvents(id, [{ kind: "orchestrator_launch", agent }]);
    orchestrators.rewritten++;
  }
}

/** The ids of `events`' turns that have no launch event. */
function unlaunchedTurns(events: readonly { kind: string; id?: string }[]): string[] {
  const launched = new Set(events.filter((event) => event.kind === "launch").map((event) => event.id));
  return events.filter((event) => event.kind === "turn" && !launched.has(event.id)).map((event) => event.id as string);
}

async function migratePlanLogs(planners: Tally, architects: Tally): Promise<void> {
  for (const name of await ifMissing(readdir(plannersRoot()), [])) {
    const store = decodeURIComponent(name);
    const hasPlannerLog = existsSync(join(plannerDir(store), "log.jsonl"));
    const hasArchitectLog = existsSync(join(architectDir(store), "log.jsonl"));
    const plan = await readPlan(store);
    if (plan === undefined) {
      if (hasPlannerLog) planners.skipped.push(`${store}: no plan record`);
      if (hasArchitectLog) architects.skipped.push(`${store}: no plan record`);
      continue;
    }
    let settings: ModelSettings;
    try {
      settings = await repoSettings(plan.repo);
    } catch (error) {
      if (!(error instanceof RepositoryGone)) throw error;
      if (hasPlannerLog) planners.skipped.push(`${store}: ${error.message}`);
      if (hasArchitectLog) architects.skipped.push(`${store}: ${error.message}`);
      continue;
    }
    if (hasPlannerLog) {
      const turns = unlaunchedTurns(await readPlannerLog(store));
      const agent = launchOf(settings, "planner", null, "high");
      for (const id of turns) await appendPlannerEvent(store, { kind: "launch", id, agent });
      if (turns.length > 0) planners.rewritten++;
      else planners.converted++;
    }
    if (hasArchitectLog) {
      const turns = unlaunchedTurns(await readArchitectLog(store));
      const agent = launchOf(settings, "architect", null, "medium");
      for (const id of turns) await appendArchitectEvent(store, { kind: "launch", id, agent });
      if (turns.length > 0) architects.rewritten++;
      else architects.converted++;
    }
  }
}

/** The settings a scout resolved its tier from: its wave's overrides when a wave called it, else its repository's. */
async function scoutSettings(item: { repo: string; caller_kind: string; caller_id: string | null }): Promise<ModelSettings> {
  if (!existsSync(item.repo)) throw new RepositoryGone(`repository ${item.repo} is gone`);
  if (item.caller_kind !== "wave" || item.caller_id === null) return repoSettings(item.repo);
  const wave = await readWave(item.caller_id).catch(() => undefined);
  if (wave === undefined) throw new RepositoryGone(`its wave ${item.caller_id.slice(0, 8)} is gone`);
  return resolveSettings([wave.declaration.overrides as StoredSettings]);
}

async function migrateScouts(scouts: Tally): Promise<void> {
  for (const dir of await scoutDirs()) {
    const logFile = join(dir, "scout.jsonl");
    if (!existsSync(logFile)) continue;
    let skipReason: string | null = null;
    const changed = await rewriteLines(logFile, async (line) => {
      const action = JSON.parse(line) as { op?: string; data?: { repo: string; caller_kind: string; caller_id: string | null; model?: string | null; tier?: Tier } };
      const item = action.data;
      if (action.op !== "add" || item === undefined || item.tier !== undefined) return null;
      try {
        const agent = launchOf(await scoutSettings(item), "scout", item.model, null);
        return JSON.stringify({ ...action, data: { ...item, ...agent } });
      } catch (error) {
        if (!(error instanceof RepositoryGone)) throw error;
        skipReason = error.message;
        return null;
      }
    });
    if (skipReason !== null) scouts.skipped.push(`${dir}: ${skipReason}`);
    else if (changed) {
      await dropLogCache(logFile);
      scouts.rewritten++;
    } else scouts.converted++;
  }
}

/** Migrates the factory home of this process (`factoryHome()`); returns one summary line per format. */
export async function migrateAgentLaunches(): Promise<string[]> {
  const tallies = {
    sessions: new Tally("task sessions"),
    records: new Tally("task records"),
    reviews: new Tally("wave logs (reviews)"),
    orchestrators: new Tally("wave logs (orchestrator launch)"),
    planners: new Tally("planner logs"),
    architects: new Tally("architect logs"),
    scouts: new Tally("scout logs"),
  };
  await migrateTasks(tallies.sessions, tallies.records);
  await migrateWaves(tallies.reviews, tallies.orchestrators);
  await migratePlanLogs(tallies.planners, tallies.architects);
  await migrateScouts(tallies.scouts);
  return Object.values(tallies).map((tally) => tally.line());
}

if (import.meta.main) for (const line of await migrateAgentLaunches()) console.log(line);
