/**
 * The `scout` tool for supervisor sessions and factory agents: `scouts.start` with the caller's choice to wait. Refused
 * in a scout's own pi (`FACTORY_SCOUT_ID`): a scout starts no scout.
 * - A coder's report is owed to it: `held` (its `agent_before_settle`) waits until every owed scout ended, so the
 *   coder's turn does not end before its scouts reported. A supervisor's report is a factory notice
 * - One report per scout: a waited call (`notices.claim`) and the notifier (`notices.pending`) claim the same key in
 *   the core, and the notifier skips the scouts a call waits for
 * - Scouts are started and read through the CLI child (`callFactoryToolChild`, `factoryCall`), in the caller's cwd
 */
import { setTimeout as sleep } from "node:timers/promises";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { present, scoutCard, scoutEndTitle } from "../views/cards.ts";
import { FINAL_SCOUT_STATES } from "../answers.ts";
import type { ScoutView } from "../agents/scouts.ts";
import { isRecord, short } from "../base/util.ts";
import { callFactoryToolChild, cliJsonSync, factoryCall, factoryView, toolError, toolFailureLine, toolText } from "./tool.ts";
import { agentChildEnv, isScoutPi } from "./agent-values.ts";

export const SCOUT_TOOL_NAME = "scout";
/** The custom message that carries a scout's report to a coder. */
export const SCOUT_REPORT_TYPE = "factory-scout";

export const SCOUT_TOOL_DESCRIPTION = [
  "Send a read-only scout into your working directory: it answers a concern (and questions) from the repository's map, explores where the map is not current, writes the notes of the files it reads, may write the overviews of the directories you give it (writes) and reports RESULT (the answer) / ANSWERS (one per question), then MISSING / DECISIONS / KEY FACTS / FILES / MEMORY (the map entries it wrote or confirmed).",
  "- length: brief, normal (default) or full (complete, untruncated); a supervisor's factory report carries RESULT and ANSWERS and names the report file for the rest",
  "- wait: true returns the report, after 15 minutes at the latest with what it wrote so far; wait: false returns its id at once and the report follows: to a coder as a message before its turn ends, to a supervisor as a factory report",
  "- At most four of yours run at once, more queue",
  "- A concern a scout of the same repository is working on is joined, whoever started it: you get that scout's report",
  "- tier: mini for lookups (where a key, a label, a style value or a docs line lives); small (default) when the answer needs judgement",
].join("\n");

const POLL_MS = 1_000;
const WAIT_MS = 15 * 60_000;
const getScout = async (id: string, cwd: string) => (await factoryCall("scouts.get", { id }, { cwd })).scout;
/** Whether this call claimed the scout's report notice: false when the notifier delivered it already. */
const claimReport = async (id: string, ctx: ExtensionContext) => {
  const origin = ctx.sessionManager.getSessionId();
  return (await factoryCall("notices.claim", { origin, scout: id }, { cwd: ctx.cwd, origin })).claimed;
};

export interface ScoutToolOptions {
  /** Whether the session is a coder's: a task's own session. */
  isCoder(): boolean;
  /** Whether the coder's turn end waits for its scouts: its task is `running` (default: `isCoder`). */
  holds?(): boolean;
}

export interface ScoutTracker {
  /** One scout call, `{concern, questions?, writes?, length?, wait?, repo?}`: the answer as text and the full view. */
  call(params: unknown, signal: AbortSignal | undefined, ctx: ExtensionContext): Promise<{ text: string; result: { scout: ScoutView; timedOut: boolean; joined: boolean } }>;
  /** Waits until every scout owed to the coder ended (or `stop` says so) and answers their reports, each once. */
  held(stop: () => boolean): Promise<ScoutReportDraft[]>;
  /** The scouts a supervisor's call waits for now: the notifier leaves them to the call. */
  waiting: ReadonlySet<string>;
}

export type ScoutReportDraft = { type: "custom_message"; customType: typeof SCOUT_REPORT_TYPE; content: string; display: true; details: { scout: string } };

export function scoutEnded(scout: ScoutView): boolean {
  return FINAL_SCOUT_STATES.includes(scout.state) || scout.interrupted;
}

/** `factory: scout <id> reported` (or how it ended) and its card's text. */
export function scoutReportText(scout: ScoutView): string {
  const title = scoutEndTitle(scout);
  return `factory: ${present(() => scoutCard(scout, title), title).text}`;
}

/** The agent's text of a `scouts.start` answer. */
const answerText = async (scout: ScoutView, timedOut: boolean, joined: boolean, cwd: string) => (await factoryView("scouts.start", {}, { scout, timedOut, joined }, cwd)).text;

export function createScoutTracker(options: ScoutToolOptions): ScoutTracker {
  /** The coder's scouts whose report it has not had, each with the cwd of the call that started it. */
  const owed = new Map<string, string>();
  const waiting = new Set<string>();

  const waitFor = async (id: string, cwd: string, signal: AbortSignal | undefined): Promise<ScoutView> => {
    const deadline = Date.now() + WAIT_MS;
    for (;;) {
      const scout = await getScout(id, cwd);
      if (scoutEnded(scout) || signal?.aborted || Date.now() >= deadline) return scout;
      await sleep(POLL_MS);
    }
  };

  return {
    waiting,

    async call(params, signal, ctx) {
      const coder = options.isCoder();
      const started = await callFactoryToolChild({
        params: { ...(isRecord(params) ? params : {}), action: "scouts.start", wait: false },
        role: "supervisor",
        cwd: ctx.cwd,
        origin: ctx.sessionManager.getSessionId(),
        signal,
      });
      const { scout, joined } = started.result as { scout: ScoutView; joined: boolean };
      const holds = coder && (options.holds?.() ?? true);
      const later = holds ? "its report arrives as a message before your turn ends" : coder ? "read its report with scouts.get" : "its report arrives as a factory report";
      if (holds) owed.set(scout.id, ctx.cwd);
      if (!isRecord(params) || params.wait !== true) return { text: `${await answerText(scout, false, joined, ctx.cwd)}\n${later}`, result: { scout, timedOut: false, joined } };
      if (!coder) waiting.add(scout.id);
      let view: ScoutView;
      try {
        view = await waitFor(scout.id, ctx.cwd, signal);
      } finally {
        waiting.delete(scout.id);
      }
      if (!scoutEnded(view)) return { text: `${await answerText(view, true, joined, ctx.cwd)}\n${later}`, result: { scout: view, timedOut: true, joined } };
      if (coder) owed.delete(view.id);
      // The notifier may have claimed it before this call waited for it: then it was delivered there.
      else if (!(await claimReport(view.id, ctx))) {
        return { text: `scout ${short(view.id)} ${view.state}: its report arrived as a factory report`, result: { scout: view, timedOut: false, joined } };
      }
      return { text: await answerText(view, false, joined, ctx.cwd), result: { scout: view, timedOut: false, joined } };
    },

    async held(stop) {
      const drafts: ScoutReportDraft[] = [];
      while (owed.size > 0 && !stop()) {
        for (const [id, cwd] of [...owed]) {
          const scout = await getScout(id, cwd).catch(() => undefined);
          // A scout whose record is gone reports nothing more.
          if (scout !== undefined && !scoutEnded(scout)) continue;
          if (!owed.delete(id) || scout === undefined) continue;
          drafts.push({ type: "custom_message", customType: SCOUT_REPORT_TYPE, content: scoutReportText(scout), display: true, details: { scout: id } });
        }
        if (owed.size > 0 && !stop()) await sleep(POLL_MS);
      }
      return drafts;
    },
  };
}

/**
 * Registers `scout`; answers the tracker the extension holds the turn end with.
 * `isReview`: a factory agent's scout, which always waits and explores the agent's own folder (its pi-slot).
 */
export function registerScoutTool(pi: ExtensionAPI, tracker: ScoutTracker, isReview = false): void {
  // The action's own schema (closed, its required keys) with the properties this variant offers.
  const { params: startSchema } = cliJsonSync<{ params: { properties: Record<string, Record<string, unknown>> } }>(["actions", "scouts.start", "--json"], agentChildEnv());
  const { properties } = startSchema;
  // A factory agent's scout runs on the scout role's tier: it picks none.
  const { wait: _wait, repo: _repo, tier: _tier, ...reviewProperties } = properties;
  const variant =
    !isReview
      ? { description: SCOUT_TOOL_DESCRIPTION, promptSnippet: "Ask a read-only scout about the code; wait for its report or let it follow", properties, params: async (params: unknown) => params, late: undefined }
      : {
          description:
            "Send a read-only scout into the work under review: it answers a concern (and questions) from the repository's map, explores where the map is not current, writes the notes of the files it reads, may write the overviews of the directories you give it (writes) and reports RESULT (the answer) / ANSWERS (one per question), then MISSING / DECISIONS / KEY FACTS / FILES / MEMORY (the map entries it wrote or confirmed); length: brief, normal (default) or full (complete, untruncated). The call waits for the report, 15 minutes at the latest.",
          promptSnippet: "Ask a read-only scout about the code and wait for its report",
          properties: reviewProperties,
          params: async (params: unknown) => ({ ...(isRecord(params) ? params : {}), wait: true }),
          // Instead of where its report would arrive: a reviewer cannot read it later.
          late: "its report did not arrive in time: go on without it",
        };
  pi.registerTool({
    name: SCOUT_TOOL_NAME,
    label: "Scout",
    description: variant.description,
    promptSnippet: variant.promptSnippet,
    parameters: { ...startSchema, properties: variant.properties },
    async execute(_toolCallId, params: unknown, signal, _onUpdate, ctx) {
      if (isScoutPi()) return toolError("a scout starts no scout");
      try {
        const { text, result } = await tracker.call(await variant.params(params), signal, ctx);
        if (result.timedOut && variant.late !== undefined) return toolText(`${await answerText(result.scout, true, result.joined, ctx.cwd)}\n${variant.late}`, result);
        return toolText(text, result);
      } catch (error) {
        return toolError(toolFailureLine(error));
      }
    },
  });
}
