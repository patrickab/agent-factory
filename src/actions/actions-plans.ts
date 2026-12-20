/**
 * The plans namespace: `plans.finish`, `plans.get`, `plans.report` and `points.close` over the plan's domain
 * (`plan-landing.ts`, `plan-answer.ts`, `plan-report.ts`, `plan-points.ts`), and the notice of an ended landing's push and hook.
 */
import { arr, bool, opt, str } from "@earendil-works/pi-schema";
import { action, namespace } from "./action.ts";
import { MODEL_ROLES, type ModelRole, type PlanAnswer, type PlanSpecification, type SpecificationState, type WaveStage, type WaveState, type WaveTaskState } from "../answers.ts";
import { lineNotice, notice } from "../views/cards.ts";
import { card, type CardRow } from "../base/card.ts";
import type { LandHookEnd } from "../task/land-hook.ts";
import type { MapReport } from "../agents/map-use.ts";
import type { Notice } from "../notify/notify.ts";
import { closePoints, type Point } from "../plan/plan-points.ts";
import { coldResumeText, planReport, toolFailureText, writePlanReport } from "../stats/plan-report.ts";
import { specificationMarkdown } from "../plan/plan-store.ts";
import { finishPlan, PLAN_FIX_WAVES } from "../plan/plan-landing.ts";
import { planAnswer, planStageText } from "../views/plan-answer.ts";
import { planCard } from "../views/plan-card.ts";
import { dollars, FactoryError, nonEmpty, short } from "../base/util.ts";

const PLAN = str({ description: "The plan's store" });

/** An ended landing's push and `hooks.after_land` of a Pi session, told once: key `land-hook:<id>:ended`. */
function landHookNotice(hook: LandHookEnd): Notice {
  const landing = hook.plan === null ? `${hook.branch} at ${short(hook.commit)}` : `plan ${hook.plan}`;
  const failedPush = hook.pushError === null ? [] : [`push of ${hook.branch} in ${hook.repo} failed: ${hook.pushError}`];
  const ranCommands = hook.commands.length === 0 ? [] : [`hooks.after_land of ${landing} exited ${hook.exitCode}`];
  const title = [...failedPush, ...ranCommands].join("; ") || `${landing} pushed`;
  const isSuccess = hook.exitCode === 0 && hook.pushError === null;
  const tone = isSuccess ? "quiet" : "attention";
  const rows = [
    { label: "landed", text: `${hook.branch} at ${short(hook.commit)}` },
    { label: "log", text: hook.log },
  ];
  const key = `land-hook:${hook.id}:ended`;
  const build = () => card("action", tone, title, { text: hook.tail, rows });
  return isSuccess ? lineNotice(key, hook.origin, title, build) : { ...notice(key, hook.origin, title, build), needsAnswer: true };
}

function waveMarkdown(wave: WaveState): string[] {
  const taskLine = (task: WaveTaskState) => {
    const files = task.files.length > 0 ? ` (${task.files.join(", ")})` : "";
    return `  - ${task.key}: ${task.state}${task.commit === null ? "" : ` ${short(task.commit)}`}, ${task.title}${files}`;
  };
  return [`- ${wave.tag}: ${wave.stage}, ${dollars(wave.cost)}`, ...wave.tasks.map(taskLine)];
}

/** The plan as one markdown document: per specification what was asked, then where it stands. */
function planMarkdown(state: PlanAnswer): string {
  const specificationStateMarkdown = (specification: PlanSpecification & SpecificationState) => [
    specificationMarkdown(specification),
    "### State",
    `cost: ${dollars(specification.cost)}`,
    ...state.waves.filter((wave) => specification.waves.includes(wave.tag)).flatMap(waveMarkdown),
    "",
  ];
  const unserved = state.waves.filter((wave) => wave.specifications.length === 0);
  const unservedMarkdown = unserved.length === 0 ? [] : ["## Waves serving no specification", "", ...unserved.flatMap(waveMarkdown)];
  return [...state.specifications.flatMap(specificationStateMarkdown), ...unservedMarkdown].join("\n").trimEnd();
}

function specificationRow(specification: { id: string; title: string } & SpecificationState, stages: Map<string, WaveStage> = new Map()) {
  const waves = specification.waves.map((tag) => (stages.has(tag) ? `${tag} (${stages.get(tag)})` : tag));
  return { label: specification.id, text: `${specification.title}: ${dollars(specification.cost)}${waves.length > 0 ? `, ${waves.join(", ")}` : ""}` };
}

function mapText(map: MapReport): string {
  const reads = map.orchestratorReadsBeforeFirstTask.map(({ wave, reads }) => `${wave} ${reads}`).join(", ") || "none";
  const writes = `${map.confirms} confirms, ${map.replacements} replacements, ${map.refusedWrites} refused`;
  return `${map.pagesDelivered} pages delivered (${map.pagesCurrent} current), ${map.pagesCited} cited, writes: ${writes}; orchestrator reads before its first task: ${reads}`;
}

/** Each role with a cache share over its agents' whole sessions, as a rounded percentage. */
function cacheText(cache: Record<ModelRole, number | null>): string {
  const shares = MODEL_ROLES.flatMap((role) => (cache[role] === null ? [] : [`${role} ${Math.round(cache[role] * 100)}%`]));
  return shares.length === 0 ? "none" : shares.join(", ");
}

function pointRow(point: Point): CardRow {
  const place = point.file === null ? "" : `${point.file}${point.line === null ? "" : `:${point.line}`}: `;
  const origin = point.task === null ? point.wave : `${point.wave}, task ${point.task}`;
  const left = point.why === null ? "" : ` · left: ${point.why}`;
  return { label: `${point.id} ${point.kind}`, text: `${place}${point.text} (${origin})${left}` };
}



export const PLANS = namespace({
  name: "plans",
  actions: {
    "plans.finish": action({
      summary: "Land a finished plan's central branch on its target, after merging the target into it",
      help: [
        "- Call once the owner approved the merge",
        "- Brings the target into the central branch first (fast-forward or one merge commit), proves that tip green, then lands it on the target: rebase onto a moved target, autostash of a dirty checkout",
        "- The store and the central worktree stay",
        "- Answers {plan, branch, target, commit, alreadyLanded, push}; alreadyLanded: the target held the tip, nothing ran; push: what the push of the target to its upstream did (pushed, not pushed: no upstream, push refused: git's error line), null with push: false; a refused push also comes as a notice",
        "- Answers {plan, branch, target, commit, proof} while the proof of commit (the synced tip) runs: the plan lands by itself once it passes",
        "- Answers {plan, branch, target, commit, checkoutCollides} while uncommitted files of the target's checkout (the owner's) collide with the landing: nothing moved, the files are noted once per commit, the plan lands by itself once they are gone",
        "- A landing notes the plan's card on its last ended wave and starts the specifications that waited on it",
        "- Refused while a wave of the plan is not merged or cancelled",
        "- Refused while a specification of the plan's repository has no merged wave serving it; records the landing as failed, naming them: merge a wave for each or remove it from the plan",
        "- A stop declares the plan's fix wave <plan name>/fix-<n> (one `fix:` task, after the plan's last merged wave), records the landing as failed naming it and answers {plan, branch, target, commit, fixWave: {id, tag}}; the plan lands again once that wave is final. The stops:",
        "  - a conflict merging the target into the central branch, or of the landing's rebase: central moves to the target merged in with its conflict markers (commit)",
        "  - uncommitted changes of the plan's worktree that do not apply on the synced tip: kept under refs/factory/plans/<plan name>/worktree-<n>, the worktree reset clean and synced, central moves to them merged onto the synced tip with their markers",
        "  - a failed proof of the tip (none passes or runs) or a failed merge gate of the landing: central stays",
        `- Past ${PLAN_FIX_WAVES} fix waves, or without a merged wave, a stop fails: a failed proof is answered with its commit, gate and log while a new proof runs; a conflict, a failed merge gate or uncommitted changes in the central worktree fail the landing`,
      ].join("\n"),
      params: { plan: PLAN },
      mutates: true,
      repair: true,
      run: (params, { origin, env }) => {
        const plan = nonEmpty(params.plan);
        if (plan === undefined) throw new FactoryError("not_found", "plans.finish: (none) is no plan store; give the plan store <repo dir>/<plan name>");
        return finishPlan(plan, { origin, env, writePlanReport, planCard });
      },
      view: (finished) =>
        finished.fixWave !== undefined
          ? card("action", "quiet", `plan ${finished.plan} waits for its fix wave ${finished.fixWave.tag}`, {
              rows: [
                { label: "fix wave", text: `${finished.fixWave.tag} (${short(finished.fixWave.id)}): the plan lands again once it is final` },
                { label: "commit", text: `${finished.branch} at ${short(finished.commit)}` },
              ],
            })
          : finished.proof !== undefined
            ? card("action", "quiet", `plan ${finished.plan} waits for its proof`, {
                rows: [
                  { label: "proof", text: `lands by itself once proof ${short(finished.proof)} passes` },
                  { label: "commit", text: `${finished.branch} at ${short(finished.commit)}` },
                ],
              })
            : finished.checkoutCollides !== undefined
              ? card("action", "attention", `plan ${finished.plan} waits for uncommitted files of ${finished.target}'s checkout`, {
                  rows: [
                    { label: "files", text: finished.checkoutCollides.join(", ") },
                    { label: "commit", text: `${finished.branch} at ${short(finished.commit)}` },
                  ],
                })
              : card("action", "quiet", `finished plan ${finished.plan}`, {
                  rows: [
                    { label: "landed", text: `${finished.branch} on ${finished.target}` },
                    { label: "commit", text: finished.commit },
                  ],
                }),
    }),
    "plans.get": action({
      summary: "Read a plan by specification: its specifications with their state and its waves",
      help: [
        "- Answers {version, plan, stage, landed, landingFailure, minorsWaves, specifications, waves, unknown}:",
        "  - version: the answer's shape version, raised on a break (absent counts as 1)",
        "  - stage: open, landed or landing_failed; landed {target, commit, at} | null: the last landing; landingFailure {reason, at} | null: the last failed landing, cleared by a landing; minorsWaves: ids of the minors waves the plan declared",
        "  - specifications: the brainstorm specifications of the plan for its repository in order, each as stored {id, title, repo, today, requirements, constraints, from} plus cost (its waves' known costs summed) and waves (tags naming it, oldest first); a wave serving several counts whole in each",
        "  - costs in dollars, unrounded, null when unknown; unknown: {kind, id, why}[] each agent whose usage is unknown",
        "  - waves: every wave of the plan once: {id, tag, title, stage, specifications, cost (its agents' runs, its orchestrator included; a final wave's from its kept record), tasks: {key, title, state, commit (of its last merge) | null, files (declared)}[]}",
        "- The text holds the stage, one line per specification (id, title, cost, its waves with their stages) and the waves serving no specification; `full: true` adds the whole plan document: each specification as written with its waves' tasks",
      ].join("\n"),
      params: { plan: PLAN, full: opt(bool({ description: "true: the text adds every specification's whole document and its waves' tasks. Default: one line per specification" })) },
      mutates: false,
      run: (params) => planAnswer(params.plan),
      view: (state, params) => {
        const stages = new Map(state.waves.map((wave) => [wave.tag, wave.stage]));
        const unserved = state.waves.filter((wave) => wave.specifications.length === 0).map((wave) => ({ label: wave.tag, text: `${wave.stage}, ${dollars(wave.cost)}, serves no specification` }));
        const stageRow = { label: "stage", text: planStageText(state) };
        const specificationRows = state.specifications.map((specification) => specificationRow(specification, stages));
        return card("action", "quiet", `plan ${state.plan}`, { rows: [stageRow, ...specificationRows, ...unserved], ...(params.full === true ? { text: planMarkdown(state) } : {}) });
      },
    }),
    "plans.report": action({
      summary: "Read-only numbers of a plan for the retro, by specification and per wave and task",
      help: [
        "- Read-only: writes nothing; `coldResumes` are as the plan's last wave merge or landing recorded them",
        "- Costs in dollars, unrounded, each over the agents' runs (a final wave's from its kept record); null when unknown",
        "- `plan`, `cost`: the plan's total, the runs of every wave, the architect and the plan's scouts counted once",
        "- `unknown {kind, id, why}[]`: each agent whose usage is unknown, left out of every cost",
        "- `stage` (open, landed, landing_failed), `landed {target, commit, at} | null` (the last landing), `landingFailure {reason, at} | null` (the last failed landing, cleared by a landing), `minorsWaves` (ids of the minors waves the plan declared)",
        "- `orchestrator {cost}`: the waves' orchestrators summed (already inside each wave's cost)",
        "- `architect {cost, launches}` (its turns), `scouts {cost}` (the plan's own scouts); launches are distinct (tier, model, thinking) in order of first use",
        "- `cache {coder, reviewer, orchestrator, scout, architect}`: per role the share of all input tokens of its agents' sessions read from the cache, 0..1; null without one",
        "- `coldResumes {role, count, extraCost}[]`: per role with any, requests sent after the prompt cache expired and their extra cost in dollars",
        "- `toolFailures {role, count, probes, failures {at, role, agent, tool, action, error}[]}[]`: per role with any, failed tool calls oldest first and the count of probes (a bash exit 1 printing nothing, an ls/cat or read of a missing path), which are no failures; the supervisor's while the plan's waves ran",
        "- `specifications {id, title, cost, waves}[]`: per specification of the plan its waves and summed cost; a wave serving several counts whole in each",
        "- `waves[]`: id, tag, stage, orchestrator {output, cost, launches}, reviewer {launches}, scouts {id, concern, agent}[], cost, timeMs per stage, reviews, rejections with cited files, timeouts, flaky, specifications, feedback count",
        "- `waves[].tasks[]`: key, state (pending before it started), cost, rounds, timeMs, timeouts, flaky, questions, agents (coder and reviewer launches)",
        "- `points {open, closed}`: the open points with kind, place, wave and task; the count of closed ones",
        "- `summary {title, items}[]`: the details the landing card only counts, sections with items only: each wave's last closing (deviations, owner changes, breaking changes, limits, follow-ups), migrations, each distinct decision, frictions, open points",
        "- `map {pagesDelivered, pagesCurrent, confirms, replacements, refusedWrites, pagesCited, orchestratorReadsBeforeFirstTask {wave, reads}[]}`: the plan's use of the repository map, absent without any: delivered pages with an overview and how many were current, map_write outcomes, directories delivered or read that a wave decision names as `<directory>/`, per wave with an orchestrator its `read` calls before its first waves.add (its brief left out)",
      ].join("\n"),
      params: { plan: str({ description: "The plan's store, as plans.get names it" }) },
      mutates: false,
      run: (params) => planReport(params.plan),
      view: (report) =>
        card("action", "quiet", `report of plan ${report.plan}: ${dollars(report.cost)}`, {
          rows: [
            { label: "stage", text: planStageText(report) },
            { label: "orchestrator", text: dollars(report.orchestrator.cost) },
            { label: "plan scouts", text: dollars(report.scouts.cost) },
            { label: "cache", text: cacheText(report.cache) },
            { label: "cold resumes", text: coldResumeText(report.coldResumes) },
            { label: "tool failures", text: toolFailureText(report.toolFailures) },
            ...(report.map === undefined ? [] : [{ label: "map", text: mapText(report.map) }]),
            ...report.specifications.map((specification) => specificationRow(specification)),
            ...report.waves.filter((wave) => wave.specifications.length === 0).map((wave) => ({ label: wave.tag, text: `${dollars(wave.cost)}, ${wave.tasks.length} tasks` })),
            ...report.points.open.map(pointRow),
            ...(report.points.closed === 0 ? [] : [{ label: "closed points", text: String(report.points.closed) }]),
          ],
        }),
    }),
    "points.close": action({
      summary: "Close or drop points of a plan's open-points list",
      help: [
        "- A point: something a reviewer or coder noted in a merged wave that no round acted on: a minor finding, a handover, a risk or a contract change request. The factory appends a wave's points to its plan's list when the wave merges",
        "- `ids`: whole point ids, 8 hex chars computed from the point's content, as `plans.report` lists them",
        "- Default: the points are marked closed (handled) and stay on the list; `drop: true` removes them for good (never valid, or of no interest): a dropped point never comes back",
        "- Answers `{store, changed: Point[] (the points as they were before), dropped, open: the list's open count after}`",
        "- Refused (`not_found`) when an id is not on the list (dropped ones count as absent); nothing is written then",
      ].join("\n"),
      params: {
        plan: str({ description: "The plan whose list holds the points" }),
        ids: arr(str(), { description: "Whole point ids (8 hex chars)" }),
        drop: opt(bool({ description: "true: remove the points for good. Default: mark them closed" })),
      },
      mutates: true,
      run: (params) => closePoints(params.plan, params.ids, params.drop === true),
      view: (result) =>
        card("action", "quiet", `points ${result.dropped ? "dropped" : "closed"}: ${result.changed.length}`, {
          rows: [...result.changed.map(pointRow), { label: "open points", text: String(result.open) }],
        }),
    }),
  },
  notices: (items) => (items as readonly LandHookEnd[]).map(landHookNotice),
  toolBlurb: '"points.close" settles points of a plan\'s open-points list.',
});
