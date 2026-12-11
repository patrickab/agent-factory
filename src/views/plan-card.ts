/**
 * The plan's landing card for the supervisor (contract `cards-plan`, `planCard`): landing, time, specifications with
 * their tasks' commits, minors and a summary of the orchestrators' closings, migrations, decisions, frictions and
 * open points. Built from the plan report's wave reports (`stats/plan-report.ts`); the landing gets it handed down.
 */
import { basename } from "node:path";
import { card, type CardCommit, type CardSection, type CardSpecification, type CardTask, type FactoryCard } from "../base/card.ts";
import { git } from "../base/git.ts";
import { runCommand } from "../base/run.ts";
import { errorText, FactoryError, short, toCents } from "../base/util.ts";
import { cost, sumKnown } from "../agents/metrics.ts";
import type { PlanSpecification } from "../answers.ts";
import { tasksById, type TaskRecord } from "../task/tasks.ts";
import type { WaveFile } from "../wave/wave-record.ts";
import { listWaves } from "../wave/wave-store.ts";
import { waveTaskViews } from "../wave/wave-views.ts";
import { waveFeedback } from "../plan/feedback.ts";
import { planPoints, type Point } from "../plan/plan-points.ts";
import { readPlanState } from "../plan/plan-state.ts";
import { planNameOf, planSpecifications } from "../plan/plan-store.ts";
import { planView } from "../plan/plan-views.ts";
import { toolFailureSummary, toolFailureText, waveDecisions, waveReport, type WaveReport, type WaveWindow } from "../stats/plan-report.ts";
import { cardTask } from "./cards.ts";
import { servedSpecifications } from "./plan-answer.ts";

/** `<name> <count>, ...` per distinct name in order of first appearance; `none` without any. */
function countText(names: readonly string[]): string {
  if (names.length === 0) return "none";
  return [...new Set(names)].map((name) => `${name} ${names.filter((other) => other === name).length}`).join(", ");
}

type OrchestratorClosing = { deviations: string[]; owner_changes: string[]; breaking: string[]; follow_ups: string[] };
const MAX_FOLLOW_UPS_PER_ORCHESTRATOR = 2;

/** The wave's closing: its last `orchestrated` event restates it whole; a field it lacks is []. */
function orchestratorClosing(wave: WaveFile): OrchestratorClosing {
  const closing = wave.events.findLast((event) => event.kind === "orchestrated");
  if (closing?.kind !== "orchestrated") return { deviations: [], owner_changes: [], breaking: [], follow_ups: [] };
  return { deviations: closing.deviations ?? [], owner_changes: closing.owner_changes ?? [], breaking: closing.breaking ?? [], follow_ups: closing.follow_ups ?? [] };
}

/** The deploy line of each migration script the wave's merge added; a failed git call is a line of its own. */
async function migrationLines(wave: WaveFile): Promise<string[]> {
  const merge = wave.fold.merge;
  if (merge === null) return [];
  try {
    const added = await git(runCommand, wave.declaration.repo, ["diff", "--name-only", "--diff-filter=A", merge.from, merge.to, "--", "scripts/migrate-*.ts"]);
    return added.split("\n").filter(Boolean).map((path) => `run once at deploy: bun ${path}`);
  } catch (error) {
    return [`migrations: not known (${errorText(error)})`];
  }
}

/** A wave of the landed plan: its cost in dollars (null: unknown), the specifications it serves, and its tasks with their commits once merged. */
type LandedWave = { wave: WaveFile; cost: number | null; specifications: string[]; tasks: CardTask[] };

/** The wave's tasks; each merged one with its commit, whose subject is the task's title (a conventional title is the commit's title, `commitmsg.ts`). */
async function cardTasks(wave: WaveFile, report: WaveReport, records: ReadonlyMap<string, TaskRecord>): Promise<CardTask[]> {
  const { views } = await waveTaskViews(wave.fold, { records });
  const titles = new Map(wave.fold.tasks.map((task) => [task.key, task.title]));
  return report.tasks.map(({ key, state }) => {
    const title = titles.get(key) ?? key;
    const view = views.get(key);
    return cardTask({ key, title, state, interrupted: view?.interrupted ?? false, merged: view?.merged ?? null });
  });
}

/** The one commit of a wave that landed more than one commit (a wave of one lands as that task's commit): its subject is the wave's title. */
function squashCommits({ fold }: WaveFile): CardCommit[] {
  const merge = fold.merge;
  const isSquashed = merge?.ref !== undefined && (merge.commits ?? 0) >= 2;
  return isSquashed ? [{ sha: short(merge.to), subject: fold.title }] : [];
}

/** A specification of the repository `repo` served by `serving`: their known costs summed in dollars, the merged ones' tasks and wave commits. */
function specificationOf(id: string, title: string, repo: string, serving: readonly LandedWave[]): CardSpecification {
  const merged = serving.filter((entry) => entry.wave.fold.merge !== null);
  return { id, title, repo: basename(repo), cost: sumKnown(serving.map((entry) => entry.cost)) ?? undefined, tasks: merged.flatMap((entry) => entry.tasks), landed: merged.flatMap((entry) => squashCommits(entry.wave)) };
}

/** One card specification per specification of the plan, then one in the plan's repository for the merged waves serving none. */
function cardSpecifications(specifications: readonly PlanSpecification[], landedWaves: readonly LandedWave[], planRepo: string): CardSpecification[] {
  const planned = specifications.map((specification) => {
    const serving = landedWaves.filter((entry) => entry.specifications.includes(specification.id));
    return specificationOf(specification.id, specification.title, specification.repo, serving);
  });
  const unserved = landedWaves.filter((entry) => entry.specifications.length === 0 && entry.wave.fold.merge !== null);
  return unserved.length === 0 ? planned : [...planned, specificationOf("other", "waves serving no specification", planRepo, unserved)];
}

function pointItem(point: Point): string {
  const place = point.file === null ? "" : ` (${point.file}${point.line === null ? "" : `:${point.line}`})`;
  return `${point.kind}: ${point.text}${place}`;
}


/** Decisions listed in the summary at most; the rest become one count. */
const MAX_SUMMARY_DECISIONS = 10;

/** Each distinct decision once in first-seen order, at most `MAX_SUMMARY_DECISIONS`, then the count of the rest: every orchestrator turn's `decisions` fact restates the earlier ones. */
function summaryDecisions(decisions: readonly string[]): string[] {
  const distinct = [...new Set(decisions)];
  const restCount = distinct.length - MAX_SUMMARY_DECISIONS;
  const listed = distinct.slice(0, MAX_SUMMARY_DECISIONS);
  return restCount > 0 ? [...listed, `${restCount} more`] : listed;
}

/** The summary's sections in order, each only with items: the orchestrators' closings, migrations, decisions, frictions and open points. */
async function summarySections(store: string, waves: readonly WaveFile[], windows: readonly WaveWindow[], openPoints: readonly Point[]): Promise<CardSection[]> {
  const closings = waves.map(orchestratorClosing);
  const migrations = (await Promise.all(waves.map(migrationLines))).flat();
  const decisions = (await Promise.all(waves.map((wave) => waveDecisions(store, wave)))).flat();
  const feedback = (await Promise.all(waves.map((wave) => waveFeedback(store, wave.declaration.id)))).flat();
  const toolFailures = await toolFailureSummary(store, windows);
  const frictions = [...(feedback.length === 0 ? [] : [`feedback: ${countText(feedback.map((entry) => entry.kind))}`]), ...(toolFailures.length === 0 ? [] : [`tool failures: ${toolFailureText(toolFailures)}`])];
  const sections: CardSection[] = [
    { title: "deviations", items: closings.flatMap((closing) => closing.deviations) },
    { title: "owner changes", items: closings.flatMap((closing) => closing.owner_changes) },
    { title: "breaking changes", items: closings.flatMap((closing) => closing.breaking) },
    { title: "migrations", items: migrations },
    { title: "follow-ups", items: closings.flatMap((closing) => closing.follow_ups.slice(0, MAX_FOLLOW_UPS_PER_ORCHESTRATOR)) },
    { title: "decisions", items: summaryDecisions(decisions) },
    { title: "frictions", items: frictions },
    { title: "open points", items: openPoints.map(pointItem) },
  ];
  return sections.filter((section) => section.items.length > 0);
}

/** The plan's landing card for the supervisor (contract `cards-plan`): landing, time, specifications, minors and summary; no wave tag or id. */
export async function planCard(store: string): Promise<FactoryCard> {
  const plan = await readPlanState(store);
  if (plan === null) throw new FactoryError("not_found", `${store} has no plan`);
  const { landed } = plan;
  if (landed === null) throw new FactoryError("refused", `plan ${store} has not landed`);
  const waves = await listWaves({ plan: store });
  const records = await tasksById();
  const specifications = await planSpecifications(store);
  const reports = await Promise.all(waves.map((wave) => waveReport(wave, waves, records)));
  const landedWaves = await Promise.all(
    waves.map(async (wave, index): Promise<LandedWave> => {
      const { report } = reports[index]!;
      return { wave, cost: report.cost, specifications: servedSpecifications(wave.declaration.specifications, specifications), tasks: await cardTasks(wave, report, records) };
    }),
  );
  const windows = reports.map((wave) => wave.window);
  const points = await planPoints(store);
  const minors = points.filter((point) => point.kind === "minor");
  const fixedMinors = minors.filter((point) => point.state === "closed").length;
  const began = windows.flatMap((window) => (window.began === null ? [] : [window.began])).sort()[0];
  const ended = windows.flatMap((window) => (window.ended === null ? [] : [window.ended])).sort().at(-1);
  const planRuns = (await planView(store))?.agents ?? [];
  const runs = [...reports.flatMap((wave) => wave.runs), ...planRuns];
  const subject = await git(runCommand, plan.repo, ["log", "-1", "--format=%s", landed.commit]);
  const planName = planNameOf(store);
  return card("plan", "quiet", `plan ${planName} landed`, {
    tag: planName,
    cost: toCents(cost(runs)),
    landing: { sha: short(landed.commit), subject, target: landed.target },
    time: began === undefined || ended === undefined ? undefined : Date.parse(ended) - Date.parse(began),
    specifications: cardSpecifications(specifications, landedWaves, plan.repo),
    minors: minors.length === 0 ? undefined : { fixed: fixedMinors, open: minors.length - fixedMinors },
    summary: await summarySections(store, waves, windows, points.filter((point) => point.state === "open")),
  });
}
