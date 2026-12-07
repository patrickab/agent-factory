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
      { summary: "Send a read-only scout that answers a concern from the repository's map", help: [
        "- A read-only pi child in the caller's working directory (or `repo`) on the scout role's tier (small by default): answers from the repository's map, explores where the map is not current, writes what it learns only to `writes`",
        "- Its report has the sections MISSING, DECISIONS, KEY FACTS, FILES, MEMORY",
        "- At most four scouts of one caller run at once; more queue",
        "- A concern a scout of the same repository is already working on is joined, whoever started it: the answer is that scout, and your `questions` are not asked",
        "- `wait: true`: answers once the scout reported, after 15 minutes at the latest with what it wrote so far; else answers at once and the scout reports back when done",
        "- Answers `{scout, timedOut, joined}`: `scout` with id, state, report (once done), written map paths and `contextHandle`",
        "- Refused: invalid without `writes` or with a path that is no map path (the error lists the map's files), or for an empty concern; refused when a factory agent gives `tier`, when a scout starts a scout, or when the directory has no commit",
      ].join("\n") },
      {
        concern: { type: "string", description: "What the scout finds out" },
        questions: { type: "array", items: { type: "string" }, description: "Questions the report answers" },
        wait: { type: "boolean", description: "true: answer with the report (15 minutes at the latest); default: answer at once" },
        writes: {
          type: "array",
          items: { type: "string" },
          description: "Map paths map/<area>/<subject> the scout may write: the existing file on the subject, else a new one",
        },
        repo: { type: "string", description: "The directory the scout explores. Default: the current directory" },
        tier: {
          type: "string",
          enum: [...SUPERVISOR_SCOUT_TIERS],
          description: "Supervisor only: mini for lookups, small (default) when the answer needs judgement",
        },
      },
      ["concern"],
      true,
      (_params, result: { scout: ScoutView; timedOut: boolean; joined: boolean }) => scoutCard(result.scout, startTitle(result)),
    ),
    "scouts.get": spec(
      { summary: "One scout with its state and report", help: [
        "- Answers `{scout}`: caller, concern, questions, state, usage, report (once done), the map paths it wrote, `contextHandle` for contexts.get",
      ].join("\n") },
      { id: { type: "string", description: "The scout's id or a unique prefix of it" } },
      ["id"],
      false,
      (_params, result: { scout: ScoutView }) => scoutCard(result.scout, `scout ${short(result.scout.id)}`),
    ),
  },
  get handlers(): Handlers {
    return SCOUT_HANDLERS;
  },
  notices: (items) => (items as readonly ScoutView[]).flatMap((scout) => scoutNotice(scout) ?? []),
  toolBlurb: '"scouts.start" when a question about the code needs exploring that you would otherwise read much for.',
});
