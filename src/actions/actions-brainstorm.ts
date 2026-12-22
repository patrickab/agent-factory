/**
 * The brainstorm namespace: the views' access to the repository's brainstorm (`brainstorm.ts`) as the human role
 * `user`, and the notice of a plan's ended architect turn.
 * - `brainstorm.get` reads every log and their relation graph, `brainstorm.call` runs one of the user's generated tools
 *   as the calling session (its records belong to that session) through `Log.perform` (`performUserCall`, `plan-approval.ts`), which then runs the approval of a written plan or
 *   specification
 * - `brainstorm.get` and `brainstorm.call` have no view: an agent is never offered them, since they write under the user's name
 * - `brainstorm.open` marks the calling session as a factory session of the repository's brainstorm (creating the store);
 *   it has a view, so the supervisor's `factory` tool offers it
 */
import { map, num, opt, str, unknown } from "@earendil-works/pi-schema";
import { action, namespace, primaryOf, REPO } from "./action.ts";
import { BRAINSTORM_RECORDS, type BrainstormRecordName, type PlanView } from "../answers.ts";
import { lookBrainstorm, markBrainstormSession, requireBrainstorm, type Brainstorm } from "../plan/brainstorm.ts";
import { lineNotice, notice } from "../views/cards.ts";
import { card } from "../base/card.ts";
import type { Notice } from "../notify/notify.ts";
import { performUserCall } from "../plan/plan-approval.ts";
import { FactoryError } from "../base/util.ts";
import { brainstormAnswer } from "../views/brainstorm-answer.ts";

async function brainstormOf(repoParam: string | undefined, cwd: string | undefined, origin?: string): Promise<Brainstorm> {
  return requireBrainstorm(await primaryOf(repoParam as string, cwd), origin);
}

/** The notice of a plan's ended latest architect turn, to the session it ran for; none while it runs. */
function architectNotice(view: PlanView): Notice[] {
  const turn = view.architect?.turns.at(-1);
  if (turn === undefined || turn.origin === null || turn.state === "running") return [];
  const key = `architect:${view.plan}:${turn.id}`;
  if (turn.state === "done") {
    const title = `the architect of ${view.plan} wrote the contracts`;
    const rows = turn.specifications.map(({ specification, provides, consumes }) => ({ label: specification, text: `provides ${provides.join(", ") || "none"} · consumes ${consumes.join(", ") || "none"}` }));
    return [lineNotice(key, turn.origin, title, () => card("action", "quiet", title, rows.length > 0 ? { rows } : {}))];
  }
  const title = `the architect of ${view.plan} ${turn.state}`;
  const next = { label: "next", text: "write the plan record or one of its specifications (brainstorm) to retry" };
  const error = turn.error ?? "the runner ended during the turn";
  return [{ ...notice(key, turn.origin, title, () => card("action", "attention", title, { text: error, rows: [next] }), { withText: true }), needsAnswer: true }];
}

const OPENED_TEXT = [
  "The brainstorm is open for this session.",
  "Its one tool `brainstorm` ({record, op, id?, based_on_seq?, reason?, data?}) arrives with the next turn.",
  "Every user turn brings the brainstorm's changes since the last.",
].join(" ");


export const BRAINSTORM = namespace({
  name: "brainstorm",
  actions: {
    "brainstorm.get": action({
      summary: "Read the repository's brainstorm as the user sees it",
      help: [
        "- Answers `{version, repo, store, logs, graph}`; `version`: the answer's shape version, raised on a break (absent counts as 1):",
        "  - `logs`: per record (idea, question, decision, plan, specification, point, feedback) its last `seq` and live `items`, highest priority first",
        "  - `graph`: `{nodes: {kind, id, title, state, status, cost, from, missing}[], roots}`: records, plus the waves and tasks of the plans they reached",
        "    - `status`: a question's `open` or `answered` (while a live decision closes it); a plan's from its stores (`factory_plans`): `planned` names none, `landed` all landed, else `building`; else derived for the node's subtree: `parked`, `open`, `decided`, `planned`, `building` or `landed`",
        "    - `state`: a wave's stage, a task's state, an agent's status; null for a record. `missing`: linked ids that name no node",
        "- Refused (`not_found`) when the repository has no brainstorm store",
      ].join("\n"),
      params: { repo: REPO },
      mutates: false,
      run: async ({ repo }, { cwd }) => brainstormAnswer(await lookBrainstorm(await brainstormOf(repo, cwd))),
    }),
    "brainstorm.call": action({
      summary: "Add, edit or purge one item of the repository's brainstorm as the user",
      help: [
        "- `id` is the brainstorm item id `<record>-<n>` (e.g. `idea-3`), not a task, wave or scout",
        "- Ops: `add` takes `data`; `edit` takes `id`, `based_on_seq` (the item's seq you last saw) and `data` (only the fields to change); `purge` takes `id`",
        "- `purge` deletes every line of the item from its log, leaving only a purge line: no data of it stays, its id is not reused",
        "- `reason`: optional on every op, stored on the log line",
        "- Runs as the calling session (`origin`): an added record belongs to it, an edit makes it the owner of a record without one; only the owner's turn diffs show a record's changes",
        "- `data` fields per record (every record also has `from`: an array of ids `<record>-<n>` of live items of any of the seven records it comes from; `priority`: a number, higher first, default 0):",
        "  - idea: `title` (one line), `text`, `parked` (`yes` or `no`), `priority`",
        "  - question: `title`, `text`; it is answered while a live decision's `from` names it",
        "  - decision: `title`, `text`, `priority`; answers the questions its `from` names",
        "  - plan: `plan_name` (its store name after `<repository's dir name>/`), `approved` `yes` or `no`, `architect` `yes` (the architect writes the contracts between its specifications before their waves start) or `no` (default), `priority`",
        "  - specification: `plan_name`, `title` (a conventional commit title: its wave's), `repo` (absolute path; empty: this one), `today`, `requirements`, `constraints` (each an array of single-line strings, e.g. `[\"first line\", \"second line\"]`), `priority`; the same plan's specifications its `from` names are the ones it builds on",
        "  - point: an open point of a plan's merged wave, written by the factory: `key`, `kind`, `state` (`open`, `closed`, `dropped`), `text`, `file`, `line`, `waveId`, `wave`, `task`, `why`; `from` is its plan record",
        "  - feedback: what cost an agent of a plan's wave runtime or context: `kind`, `what`, `cost`, `suggestion`, `task`, `wave`; `from` is its plan record",
        "- After a write of a plan or specification its approved plan starts: a plan store per repository of its specifications, a wave per specification whose builds-on specifications have theirs (another repository's merged and landed)",
        "  - A newly declared wave gets one quiet plan note naming the specifications of its plan and repository that have a wave but no builds-on path to or from its own (direct or through others): their waves may change the same code side by side, and a `from` link orders them",
        "- After a write the waves of edited specifications get the new goal and title (`waves.update`); a started wave's orchestrator takes it as a goal change",
        "- Answers `{item, started}`: the item after the op (`null` after purge); `started`: `{declared: wave tags, updated: tags of waves whose goal changed, waiting: specification ids}` after a plan or specification write, else null",
        "- Refused:",
        "  - an unknown record or op, `edit`/`purge` without `id`, `edit` without `based_on_seq`, a field the record does not have",
        "  - a field value of the wrong format (e.g. one string for a lines field): the message names the field and one valid call",
        "  - a ref or `from` id that names no live item of its log",
        "  - a call without a calling session; an edit or purge of a record of another brainstorm session, except an idea's purge or an edit of its `parked` alone (the idea keeps its session)",
        "  - a stale edit (the item changed after `based_on_seq`): nothing is written, the message shows the item's changes since",
        "  - an edit of a specification whose wave reviews, merges or merged: nothing is written; add a new specification for the change",
        "  - after the write, when the approved plan cannot start: no specification, an open question on its ideas, a link to no live record, a title that is no conventional commit title, a builds-on cycle, a repository that is no git repository, a reserved plan name, or a foreign store of that name; the item stays written",
      ].join("\n"),
      params: {
        repo: REPO,
        record: str({ description: "idea, question, decision, plan or specification" }),
        op: str({ description: "add, edit or purge" }),
        id: opt(str({ description: "The brainstorm item id `<record>-<n>` (edit, purge)" })),
        based_on_seq: opt(num({ description: "The item's seq you last saw (edit)" })),
        data: opt(map(unknown(), { description: "The record's field values (add; edit: only those to change); lines fields (`today`, `requirements`, `constraints`, `from`) are arrays of single-line strings" })),
        reason: opt(str({ description: "Why the change is made, stored on the log line" })),
      },
      mutates: true,
      run: async (params, { cwd, origin, env }) => {
        const record = params.record as BrainstormRecordName;
        if (!BRAINSTORM_RECORDS.includes(record)) throw new FactoryError("invalid", `brainstorm.call: ${record} is no brainstorm record`);
        if (!origin) throw new FactoryError("invalid", "brainstorm.call needs the calling session (origin): every record belongs to the brainstorm session it is written from");
        const brainstorm = await brainstormOf(params.repo, cwd, origin);
        const { op, id, based_on_seq, data, reason } = params;
        return performUserCall(brainstorm, record, { op, id, based_on_seq, data, reason }, { origin, env });
      },
    }),
    "brainstorm.open": action({
      summary: "Open the repository's brainstorm for this session",
      help: [
        "- Creates the brainstorm store when missing and marks the calling session as a brainstorm session: it gets the `brainstorm` tool with its next turn and each user turn the brainstorm's changes",
        "- Answers `{repo, store, seqs}`: `seqs` the last seq per record",
        "- Refused without a calling session",
      ].join("\n"),
      params: { repo: REPO },
      mutates: true,
      run: async ({ repo: repoParam }, { cwd, origin }) => {
        if (!origin) throw new FactoryError("invalid", "brainstorm.open needs the calling session");
        return markBrainstormSession(origin, await primaryOf(repoParam as string, cwd));
      },
      view: (result) =>
        card("brainstorm", "quiet", "brainstorm open", {
          rows: [
            { label: "store", text: result.store },
            { label: "seqs", text: Object.entries(result.seqs).map(([name, seq]) => `${name} ${seq}`).join(", ") },
          ],
          text: OPENED_TEXT,
        }),
    }),
  },
  notices: (items) => (items as readonly PlanView[]).flatMap(architectNotice),
});
