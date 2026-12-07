/** Scouts: read-only pi children that answer a concern from their repository's map (`core-scouts.ts`). */
import { notice, scoutCard } from "./cards.ts";
import { SCOUT_HANDLERS, SUPERVISOR_SCOUT_TIERS } from "./core-scouts.ts";
import { feature, spec } from "./feature.ts";
import type { Handlers } from "./feature.ts";
import { scoutNoticeKey, type Notice } from "./notify.ts";
import { FINAL_SCOUT_STATES, type ScoutView } from "./scouts.ts";
import { short } from "./util.ts";

/** `scout <id> reported`, or how else it ended. */
export function scoutEndTitle(scout: ScoutView): string {
  return `scout ${short(scout.id)} ${scout.interrupted ? "was interrupted" : scout.state === "done" ? "reported" : scout.state}`;
}

function startTitle({ scout, timedOut, joined }: { scout: ScoutView; timedOut: boolean; joined: boolean }): string {
  const id = short(scout.id);
  const outcome = scout.report !== null ? `scout ${id} reported` : timedOut ? `scout ${id}: the wait ended before the report` : `started scout ${id}`;
  if (!joined) return outcome;
  const starter = scout.caller.id === null ? scout.caller.kind : `${scout.caller.kind} ${short(scout.caller.id)}`;
  return `joined scout ${id}: it runs already, started by ${starter}; your questions are not asked, it answers its own below${scout.report !== null || timedOut ? ` (${outcome})` : ""}`;
}

function scoutNotice(scout: ScoutView): Notice | null {
  if (scout.caller.kind !== "session" || scout.caller.id === null) return null;
  const ended = FINAL_SCOUT_STATES.includes(scout.state);
  if (!ended && !scout.interrupted) return null;
  const title = scoutEndTitle(scout);
  return notice(scoutNoticeKey(scout.id), scout.caller.id, title, () => scoutCard(scout, title));
}

export const SCOUTS = feature({
  name: "scouts",
  actions: {
    "scouts.start": spec(
      "Start a scout: a read-only pi child on the scout role's tier (small by default) in the caller's working directory that answers a concern from the repository's map, explores where the map is not current, writes what it learns to its writes only and reports MISSING / DECISIONS / KEY FACTS / FILES / MEMORY. At most four of a caller run, more queue. A concern a scout of the same repository is working on is joined, whoever started it: the answer is that scout. Answers {scout, timedOut, joined}",
      {
        concern: { type: "string", description: "What the scout finds out" },
        questions: { type: "array", items: { type: "string" }, description: "Questions the report answers" },
        wait: { type: "boolean", description: "Answer once the scout reported, after 15 minutes at the latest with what it wrote so far; default false: answer with its id at once" },
        writes: {
          type: "array",
          items: { type: "string" },
          description: "The map paths the scout may write, map/<area>/<subject>: the file on the subject from the map's listing, else a new one. Without it the answer lists the map's files",
        },
        repo: { type: "string", description: "The directory the scout explores. Default: the current directory" },
        tier: {
          type: "string",
          enum: [...SUPERVISOR_SCOUT_TIERS],
          description: "The supervisor's only, refused for a factory agent's scout. mini for lookups (where a key, label or value lives); small (default) when the answer needs judgement",
        },
      },
      ["concern"],
      true,
      (_params, result: { scout: ScoutView; timedOut: boolean; joined: boolean }) => scoutCard(result.scout, startTitle(result)),
    ),
    "scouts.get": spec(
      "One scout: caller, concern, state, usage, report, the map paths it wrote, its contexts.get handle. Answers {scout}",
      { id: { type: "string", description: "The scout id or a unique prefix of it" } },
      ["id"],
      false,
      (_params, result: { scout: ScoutView }) => scoutCard(result.scout, `scout ${short(result.scout.id)}`),
    ),
  },
  get handlers(): Handlers {
    return SCOUT_HANDLERS;
  },
  notices: (items) => (items as readonly ScoutView[]).flatMap((scout) => scoutNotice(scout) ?? []),
  toolBlurb: '"scouts.start" sends a read-only scout that answers a concern from the map of a memory store (wait: true for its report, else it reports back).',
});
