/**
 * Scouts: read-only pi children that answer a concern from their repository's map (`core-scouts.ts`).
 * - The supervisor's notice carries only the report's head (RESULT, ANSWERS; section names from `prompts.ts`);
 *   `scouts.get` and a waited `scouts.start` answer the whole report
 */
import { notice, scoutCard } from "./cards.ts";
import { SCOUT_HANDLERS, SUPERVISOR_SCOUT_TIERS } from "./core-scouts.ts";
import { feature, spec } from "./feature.ts";
import type { Handlers } from "./feature.ts";
import { scoutNoticeKey, type Notice } from "./notify.ts";
import { SCOUT_REPORT_HEAD_COUNT, SCOUT_REPORT_SECTIONS } from "./prompts.ts";
import { FINAL_SCOUT_STATES, SCOUT_LENGTHS, type ScoutView } from "./scouts.ts";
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

const sectionNames = (sections: readonly { name: string }[]) => new Set(sections.map(({ name }) => name));
/** A section name as a model may write it: bare, or with markdown heading or emphasis marks. */
const sectionNameOf = (line: string): string => line.trim().replace(/^[#*\s]+|[*\s:]+$/g, "");
const HEAD_SECTIONS = sectionNames(SCOUT_REPORT_SECTIONS.slice(0, SCOUT_REPORT_HEAD_COUNT));
const LATER_SECTIONS = sectionNames(SCOUT_REPORT_SECTIONS.slice(SCOUT_REPORT_HEAD_COUNT));

/** The report up to its first later section (RESULT, ANSWERS); whole when no head section comes before one. */
function reportHead(report: string): string {
  const lines = report.split("\n");
  const firstLater = lines.findIndex((line) => LATER_SECTIONS.has(sectionNameOf(line)));
  if (firstLater === -1) return report;
  const hasHead = lines.slice(0, firstLater).some((line) => HEAD_SECTIONS.has(sectionNameOf(line)));
  return hasHead ? lines.slice(0, firstLater).join("\n").trimEnd() : report;
}

/** The supervisor's notice of an ended scout: the report's head as text, its `report` row names the file for the rest. */
function scoutNotice(scout: ScoutView): Notice | null {
  if (scout.caller.kind !== "session" || scout.caller.id === null) return null;
  const ended = FINAL_SCOUT_STATES.includes(scout.state);
  if (!ended && !scout.interrupted) return null;
  const title = scoutEndTitle(scout);
  const headOnly = { ...scout, report: scout.report === null ? null : reportHead(scout.report) };
  return notice(scoutNoticeKey(scout.id), scout.caller.id, title, () => scoutCard(headOnly, title));
}

export const SCOUTS = feature({
  name: "scouts",
  actions: {
    "scouts.start": spec(
      { summary: "Send a read-only scout that answers a concern from the repository's map", help: [
        "- A read-only pi child in the caller's working directory (or `repo`) on the scout role's tier (small by default): answers from the repository's map, explores where the map is not current, may write only the overviews of `writes`",
        "- Its report has the sections RESULT (the answer to the concern) and ANSWERS (one per question), then MISSING, DECISIONS, KEY FACTS, FILES, MEMORY",
        "- `length`: brief, normal (default) or full (the complete report); the supervisor's notice carries RESULT and ANSWERS, the report file the rest",
        "- At most four scouts of one caller run at once; more queue",
        "- A concern a scout of the same repository is already working on is joined, whoever started it: the answer is that scout, and your `questions` are not asked",
        "- `wait: true`: answers once the scout reported, after 15 minutes at the latest with what it wrote so far; else answers at once and the scout reports back when done",
        "- Answers `{scout, timedOut, joined}`: `scout` with id, state, report (once done), the directories it wrote and `contextHandle`",
        "- Refused: invalid for an empty concern or an unknown length; refused when a factory agent gives `tier`, when a scout starts a scout, or when the directory has no commit",
      ].join("\n") },
      {
        concern: { type: "string", description: "What the scout finds out" },
        questions: { type: "array", items: { type: "string" }, description: "Questions the report answers" },
        wait: { type: "boolean", description: "true: answer with the report (15 minutes at the latest); default: answer at once" },
        writes: {
          type: "array",
          items: { type: "string" },
          description: 'Directories whose overview the scout may write (repository-relative, "" the root); default none',
        },
        length: { type: "string", enum: [...SCOUT_LENGTHS], description: "How long the report may be: brief, normal (default) or full (complete, untruncated)" },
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
        "- Answers `{scout}`: caller, concern, questions, state, usage, report (once done), the directories whose overview it wrote, `contextHandle` for contexts.get",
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
