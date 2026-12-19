/**
 * The scouts namespace: `scouts.start` and `scouts.get` over the scout domain (`scouts.ts`), and the notice of an ended scout.
 * - The supervisor's notice carries only the report's head (RESULT, ANSWERS; section names from `prompts.ts`, MEMORY among the later ones);
 *   `scouts.get` and a waited `scouts.start` answer the whole report
 * - `scouts.start` finds the scout's caller, plan and wave overrides (`scoutCallerOf`, `wave/scout-caller.ts`) and hands them to `sendScout`
 */
import { arr, bool, oneOf, opt, str } from "@earendil-works/pi-schema";
import { action, namespace, primaryOf, repoPath } from "./action.ts";
import { FINAL_SCOUT_STATES } from "../answers.ts";
import { notice, scoutCard, scoutEndTitle } from "../views/cards.ts";
import { scoutNoticeKey, type Notice } from "../notify/notify.ts";
import { SCOUT_MEMORY_SECTION, SCOUT_REPORT_HEAD_COUNT, SCOUT_REPORT_SECTIONS } from "../agents/prompts.ts";
import { realPath, SCOUT_ID_ENV, SCOUT_LENGTHS, scoutDirOf, scoutTier, scoutView, sendScout, SUPERVISOR_SCOUT_TIERS, waitForScout, type ScoutView } from "../agents/scouts.ts";
import { scoutCallerOf } from "../wave/scout-caller.ts";
import { FactoryError, nonEmpty, short } from "../base/util.ts";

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
const LATER_SECTIONS = sectionNames([...SCOUT_REPORT_SECTIONS.slice(SCOUT_REPORT_HEAD_COUNT), { name: SCOUT_MEMORY_SECTION }]);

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
  // The report's head is the answer the supervisor started the scout for: it reaches the model whole.
  return notice(scoutNoticeKey(scout.id), scout.caller.id, title, () => scoutCard(headOnly, title), { withText: true });
}

export const SCOUTS = namespace({
  name: "scouts",
  actions: {
    "scouts.start": action({
      summary: "Send a read-only scout that answers a concern from the repository's map",
      help: [
        "- A read-only pi child in the caller's working directory (or `repo`) on the scout role's tier (small by default): answers from the repository's map, explores where the map is not current, writes the notes of the files it reads, may write the overviews of `writes`",
        "- Its report has the sections RESULT (the answer to the concern) and ANSWERS (one per question), then MISSING, DECISIONS, KEY FACTS, FILES, and MEMORY (the map entries it wrote or confirmed, from the factory's log)",
        "- `length`: brief, normal (default) or full (the complete report); the supervisor's notice carries RESULT and ANSWERS, the report file the rest",
        "- At most four scouts of one caller run at once; more queue",
        "- A concern a scout of the same repository is already working on is joined, whoever started it: the answer is that scout, and your `questions` are not asked",
        "- `wait: true`: answers once the scout reported, after 15 minutes at the latest with what it wrote so far; else answers at once and the scout reports back when done",
        "- Answers `{scout, timedOut, joined}`: `scout` with id, state, report (once done), the map entries it wrote (directories and files) and `contextHandle`",
        "- Refused: invalid for an empty concern or an unknown length; refused when a factory agent gives `tier`, when a scout starts a scout, or when the directory has no commit",
      ].join("\n"),
      params: {
        concern: str({ description: "What the scout finds out" }),
        questions: opt(arr(str({ minLength: 1 }), { description: "Questions the report answers" })),
        wait: opt(bool({ description: "true: answer with the report (15 minutes at the latest); default: answer at once" })),
        writes: opt(arr(str({ minLength: 1 }), { description: 'Directories whose overview the scout may write (repository-relative, "" the root); default none' })),
        length: opt(oneOf(SCOUT_LENGTHS, { description: "How long the report may be: brief, normal (default) or full (complete, untruncated)" })),
        repo: opt(str({ description: "The directory the scout explores. Default: the current directory" })),
        tier: opt(oneOf(SUPERVISOR_SCOUT_TIERS, { description: "Supervisor only: mini for lookups, small (default) when the answer needs judgement" })),
      },
      mutates: true,
      run: async (params, { cwd, env, origin, signal }) => {
        if (process.env[SCOUT_ID_ENV] !== undefined) throw new FactoryError("refused", "a scout starts no scout");
        const concern = nonEmpty(params.concern)?.trim();
        if (concern === undefined) throw new FactoryError("invalid", "scouts.start needs a concern that is not empty");
        const questions = params.questions ?? [];
        const dir = realPath(params.repo === undefined ? (cwd ?? process.cwd()) : repoPath(params.repo, cwd));
        const writes = params.writes ?? [];
        const { caller, plan, waveOverrides } = await scoutCallerOf(dir, origin);
        const tier = scoutTier(caller.kind, params.tier);
        const repo = await primaryOf(dir, undefined);
        const sent = await sendScout({ caller, plan, repo, waveOverrides, dir, concern, questions, writes, length: params.length, tier }, env);
        if (params.wait !== true) return { scout: await scoutView(sent.dir), timedOut: false, joined: sent.joined };
        return { ...(await waitForScout(sent.dir, signal)), joined: sent.joined };
      },
      view: (result) => scoutCard(result.scout, startTitle(result)),
    }),
    "scouts.get": action({
      summary: "One scout with its state and report",
      help: [
        "- Answers `{scout}`: caller, concern, questions, state, usage, report (once done), the map entries it wrote (directories and files), `contextHandle` for contexts.get",
      ].join("\n"),
      params: { id: str({ description: "The scout's id or a unique prefix of it" }) },
      mutates: false,
      run: async (params) => ({ scout: await scoutView(await scoutDirOf(params.id)) }),
      view: (result) => scoutCard(result.scout, `scout ${short(result.scout.id)}`),
    }),
  },
  notices: (items) => (items as readonly ScoutView[]).flatMap((scout) => scoutNotice(scout) ?? []),
  toolBlurb: '"scouts.start" when a question about the code needs exploring that you would otherwise read much for.',
});
