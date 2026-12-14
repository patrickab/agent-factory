/**
 * The recorded run facts (contract run-facts): their types and enumerations, the one writer (`recordRunFact`,
 * `storeText`) and the one reader (`readRunFacts`, `readPromptText`); also the tool-failure log's record and location,
 * which `stats/tool-failures.ts` builds on, so a failed write here can land in it.
 * - Store under `<factoryHome()>/run-facts/`, outside every session folder: `waves/<wave>.jsonl` (a wave's facts),
 *   `plans/<plan>.jsonl` (spec inputs), `unscoped.jsonl` (facts of no wave), `sessions/<session>` (the wave of a
 *   session's launch), `texts/<sha256>` (each text once)
 * - Session-keyed facts (`launch_parts`, `prices`, `context_change`) go to the wave of the session's recorded launch,
 *   so a `{ wave }` read parses one wave file and one plan file; a session not launched yet goes to `unscoped.jsonl`
 * - Append only: one line is one `appendFile` call with O_APPEND, so concurrent processes never interleave a line
 * - Writes never throw: a failure becomes a tool failure of the factory (`by` "factory") and the caller goes on
 */
import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, appendFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { line, Log, record, text } from "memory-store";
import type { AgentType, Tier } from "../answers.ts";
import { factoryHome } from "./settings.ts";
import { memoryStoreRoot } from "./store.ts";
import { errorText, ifMissing, jsonLines, writeAtomic } from "./util.ts";

const CONTEXT_PART_KINDS = ["systemPrompt", "brief", "map", "contracts", "other"] as const;
export type ContextPartKind = (typeof CONTEXT_PART_KINDS)[number];

/** agent: launch to exit; slot_wait: before a launch; review_wait: a round before its reviewer; answer_wait: on a question; landing: a wave's landing, gates excluded. */
export type SpanKind = "agent" | "slot_wait" | "review_wait" | "answer_wait" | "landing";
export type GateKind = "task" | "merge" | "plan" | "landing" | "proof";
export type ProviderEventKind = "provider_error" | "rate_limit" | "overload" | "retry" | "stop_reason" | "slow_response";

export type PromptPart = { name: string; kind: ContextPartKind; hash: string; chars: number };
export type TokenPrices = { input: number; output: number; cacheRead: number; cacheWrite: number };

export type LaunchFact = {
  at: string; agent: string; role: AgentType; wave: string | null; plan: string | null; model: string | null; provider: string | null; chars: Record<ContextPartKind, number>;
  session: string;
  tier: Tier | null; thinking: string | null;
  release: string | null;
  parts: PromptPart[];
  prices: TokenPrices | null;
};

export type RuntimeSpan = { wave: string; kind: SpanKind; agent: string | null; startedAt: string; endedAt: string };

export type GateFact = {
  kind: GateKind; wave: string | null; plan: string | null; task: string | null;
  queuedAt: string; startedAt: string; endedAt: string;
  steps: { name: string; durationMs: number; exit: number }[];
  passed: boolean;
  tests: { run: number; failed: number } | null;
  flaky: string[];
};

export type ProviderEvent = { at: string; agent: string; role: AgentType; wave: string | null; plan: string | null; model: string | null; provider: string | null; kind: ProviderEventKind; message: string; latencyMs: number | null };

export type MapCoverage = { unexplored: number; stale: number; check: number; current: number };
export type PlanSpecInputs = {
  plan: string; at: string;
  repo: { sourceFiles: number; sourceChars: number; map: MapCoverage };
  specifications: { id: string; requirements: number; textChars: number; estimate: string | null }[];
};

export type MergeFact = { at: string; wave: string | null; plan: string | null; task: string; taskId: string; commit: string; files: { path: string; added: number | null; removed: number | null }[] };
export type WaveFact = { at: string; wave: string; plan: string | null; repo: string; base: string; factoryYaml: string | null };
export type ContextChange = { at: string; session: string; tool: string; beforeTokens: number | null; afterTokens: number | null };

export type RunFacts = {
  coveredWaves: string[];
  launches: LaunchFact[];
  spans: RuntimeSpan[];
  gates: GateFact[];
  providerEvents: ProviderEvent[];
  specInputs: PlanSpecInputs[];
  merges: MergeFact[];
  waves: WaveFact[];
  contextChanges: ContextChange[];
};

/** A part of an agent's first context as its writer has it; the store keeps its text once by hash. */
export type PromptPartInput = { name: string; kind: ContextPartKind; text: string };
type LaunchParts = { session: string; at: string; parts: PromptPartInput[] };
type SessionPrices = { session: string; at: string; prices: TokenPrices };

/** One fact to record; `fact` names its kind (the facts' own `kind` fields are taken). */
export type RunFactInput =
  | ({ fact: "launch" } & Omit<LaunchFact, "chars" | "parts" | "prices"> & { parts: PromptPartInput[] })
  | ({ fact: "launch_parts" } & LaunchParts)
  | ({ fact: "prices" } & SessionPrices)
  | ({ fact: "span" } & RuntimeSpan)
  | ({ fact: "gate" } & GateFact)
  | ({ fact: "provider_event" } & ProviderEvent)
  | ({ fact: "merge" } & MergeFact)
  | ({ fact: "wave" } & WaveFact)
  | ({ fact: "spec_inputs" } & PlanSpecInputs)
  | ({ fact: "context_change" } & ContextChange);

/** A fact as one stored line: part texts replaced by their hashes. */
type StoredLaunch = { fact: "launch" } & Omit<LaunchFact, "chars" | "prices">;
type StoredFact =
  | StoredLaunch
  | ({ fact: "launch_parts"; session: string; at: string; parts: PromptPart[] })
  | Exclude<RunFactInput, { fact: "launch" | "launch_parts" }>;

const factsDir = () => join(factoryHome(), "run-facts");
const waveFile = (wave: string) => join(factsDir(), "waves", `${wave}.jsonl`);
const planFile = (plan: string) => join(factsDir(), "plans", `${plan}.jsonl`);
const unscopedFile = () => join(factsDir(), "unscoped.jsonl");
const sessionWaveFile = (session: string) => join(factsDir(), "sessions", session);
const textFile = (hash: string) => join(factsDir(), "texts", hash);

// The tool-failure log (its reader and the agents' recorder are stats/tool-failures.ts)

const TOOL_FAILURE_LOG = "tool-failures.jsonl";

const toolFailureRecord = record("tool-failure", {
  describe: "A tool call of an agent that ended in an error",
  fields: { tool: line({ required: true }), action: line(), error: text({ required: true }), agent: line() },
});

/** The tool failures of the plan store `store`, or with null of the factory home. */
export function toolFailureLog(store: string | null) {
  return new Log(toolFailureRecord, store === null ? join(factoryHome(), TOOL_FAILURE_LOG) : join(memoryStoreRoot(), store, "run", TOOL_FAILURE_LOG), {});
}

export async function appendToolFailure(store: string | null, failure: { tool: string; action: string; error: string; agent: string }, by: string): Promise<void> {
  const log = toolFailureLog(store);
  await mkdir(dirname(log.file), { recursive: true });
  await log.add(failure, by);
}

async function logFailedWrite(action: string, error: unknown): Promise<void> {
  try {
    await appendToolFailure(null, { tool: "run-facts", action, error: errorText(error), agent: "" }, "factory");
  } catch (logError) {
    console.error("factory: recording a run fact failed", error, logError);
  }
}

// Writing

async function appendLine(file: string, value: unknown): Promise<void> {
  await mkdir(dirname(file), { recursive: true });
  await appendFile(file, `${JSON.stringify(value)}\n`);
}

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

async function writeText(value: string): Promise<string> {
  const hash = sha256(value);
  const file = textFile(hash);
  if ((await ifMissing(readFile(file, "utf8"), null)) !== null) return hash;
  await mkdir(dirname(file), { recursive: true });
  await writeAtomic(file, value);
  return hash;
}

/** Stores `value` once per sha256 hash and answers the hash; a failed write is logged, the hash still answered. */
export async function storeText(value: string): Promise<string> {
  try {
    return await writeText(value);
  } catch (error) {
    await logFailedWrite("storeText", error);
    return sha256(value);
  }
}

export async function readPromptText(hash: string): Promise<string | null> {
  return ifMissing(readFile(textFile(hash), "utf8"), null);
}

async function storedParts(parts: PromptPartInput[]): Promise<PromptPart[]> {
  return Promise.all(parts.map(async (part) => ({ name: part.name, kind: part.kind, hash: await writeText(part.text), chars: part.text.length })));
}

async function sessionFile(session: string): Promise<string> {
  const wave = await ifMissing(readFile(sessionWaveFile(session), "utf8"), null);
  return wave === null ? unscopedFile() : waveFile(wave);
}

async function storeFact(input: RunFactInput): Promise<void> {
  switch (input.fact) {
    case "launch": {
      const stored: StoredLaunch = { ...input, parts: await storedParts(input.parts) };
      if (input.wave === null) return appendLine(unscopedFile(), stored);
      await mkdir(dirname(sessionWaveFile(input.session)), { recursive: true });
      await writeAtomic(sessionWaveFile(input.session), input.wave);
      return appendLine(waveFile(input.wave), stored);
    }
    case "launch_parts":
      return appendLine(await sessionFile(input.session), { ...input, parts: await storedParts(input.parts) });
    case "prices":
    case "context_change":
      return appendLine(await sessionFile(input.session), input);
    case "spec_inputs":
      return appendLine(planFile(input.plan), input);
    default:
      return appendLine(input.wave === null ? unscopedFile() : waveFile(input.wave), input);
  }
}

/** Appends one fact; never throws: a failed write is a tool failure of the factory and the caller goes on. */
export async function recordRunFact(input: RunFactInput): Promise<void> {
  try {
    await storeFact(input);
  } catch (error) {
    await logFailedWrite(input.fact, error);
  }
}

// Reading

async function readLines(file: string): Promise<StoredFact[]> {
  return jsonLines<StoredFact>(await ifMissing(readFile(file, "utf8"), ""));
}

async function readDirLines(dir: string): Promise<StoredFact[]> {
  // recursive: plan ids contain a slash, so their files sit in subfolders
  const names = (await ifMissing(readdir(dir, { recursive: true }), [] as string[])).filter((name) => name.endsWith(".jsonl")).sort();
  const files = await Promise.all(names.map((name) => readLines(join(dir, name))));
  return files.flat();
}

function charsByKind(parts: PromptPart[]): Record<ContextPartKind, number> {
  const chars = Object.fromEntries(CONTEXT_PART_KINDS.map((kind) => [kind, 0])) as Record<ContextPartKind, number>;
  for (const part of parts) chars[part.kind] += part.chars;
  return chars;
}

/** The latest launch of `session` at or before `at`. */
function launchAt(launchesBySession: Map<string, LaunchFact[]>, session: string, at: string): LaunchFact | undefined {
  return (launchesBySession.get(session) ?? []).filter((launch) => launch.at <= at).at(-1);
}

function foldFacts(lines: StoredFact[]): RunFacts {
  const facts: RunFacts = { coveredWaves: [], launches: [], spans: [], gates: [], providerEvents: [], specInputs: [], merges: [], waves: [], contextChanges: [] };
  const sessionAdditions: (({ fact: "launch_parts"; session: string; at: string; parts: PromptPart[] }) | ({ fact: "prices" } & SessionPrices))[] = [];
  for (const stored of lines) {
    const { fact: kind, ...fact } = stored;
    switch (stored.fact) {
      case "launch": facts.launches.push({ ...(fact as Omit<StoredLaunch, "fact">), parts: [...stored.parts], prices: null, chars: charsByKind([]) }); break;
      case "launch_parts": case "prices": sessionAdditions.push(stored); break;
      case "span": facts.spans.push(fact as RuntimeSpan); break;
      case "gate": facts.gates.push(fact as GateFact); break;
      case "provider_event": facts.providerEvents.push(fact as ProviderEvent); break;
      case "merge": facts.merges.push(fact as MergeFact); break;
      case "wave": facts.waves.push(fact as WaveFact); break;
      case "spec_inputs": facts.specInputs.push(fact as PlanSpecInputs); break;
      case "context_change": facts.contextChanges.push(fact as ContextChange); break;
      default: throw new Error(`run facts: unknown fact kind ${String(kind)}`);
    }
  }
  const byAt = <T extends { at: string }>(a: T, b: T) => a.at.localeCompare(b.at);
  const launchesBySession = Map.groupBy([...facts.launches].sort(byAt), (launch) => launch.session);
  for (const addition of sessionAdditions.sort(byAt)) {
    const launch = launchAt(launchesBySession, addition.session, addition.at);
    if (launch === undefined) continue;
    if (addition.fact === "prices") launch.prices = addition.prices;
    else launch.parts.push(...addition.parts);
  }
  for (const launch of facts.launches) launch.chars = charsByKind(launch.parts);
  facts.coveredWaves = facts.waves.map((wave) => wave.wave);
  return facts;
}

/**
 * The recorded facts of one wave (plus the spec inputs of the plan its `wave` fact names, and its sessions' context
 * changes) or of every wave.
 * An empty store answers empty lists; a record file that exists but cannot be read throws.
 */
export async function readRunFacts(scope: { wave: string } | "all"): Promise<RunFacts> {
  if (scope === "all") {
    const [waves, plans, unscoped] = await Promise.all([readDirLines(join(factsDir(), "waves")), readDirLines(join(factsDir(), "plans")), readLines(unscopedFile())]);
    return foldFacts([...waves, ...plans, ...unscoped]);
  }
  const waveLines = await readLines(waveFile(scope.wave));
  const plan = waveLines.find((stored) => stored.fact === "wave")?.plan ?? null;
  const planLines = plan === null ? [] : await readLines(planFile(plan));
  return foldFacts([...waveLines, ...planLines]);
}
