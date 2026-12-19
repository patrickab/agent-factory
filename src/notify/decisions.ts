/**
 * Decisions: a supervisor's action that settles something, the notice key it answers read from state at call time,
 * and the log of a session's decisions (`decisions/<origin>.jsonl`, append-only).
 * - The log also holds decisions the supervisor took on the owner's behalf (`decisions.record`, contract
 *   `decision-record`): their entry carries `onBehalf`; gigachad-bot reads the shape, so it changes additively only
 * - An action declares how its cause is read (`action.ts` `decides`): a `Cause` makes the action a
 *   decision, null leaves it an action
 * - The keys are those of `notify.ts`, computed by its own functions: an answer names exactly the notice it settles
 * - A task of a wave that does not build answers its wave's notice (the wave's speaks for it then)
 */
import { join } from "node:path";
import type { FactoryCard } from "../base/card.ts";
import { findTaskOrPending, isPending } from "../wave/wave-task-steps.ts";
import type { TaskView } from "../task/task-views.ts";
import { lookWave, taskView } from "../wave/wave-views.ts";
import { Log, record } from "memory-store";
import { orchestratorQuestionKey, taskNotice, waveNotice } from "./notify.ts";
import { factoryHome } from "../base/settings.ts";
import type { WaveStage } from "../answers.ts";
import type { WaveFile } from "../wave/wave-record.ts";
import { listWaves, findWave } from "../wave/wave-store.ts";
import { FactoryError } from "../base/util.ts";

/** What a decision answers: the notice key it settles, absent when it settles nothing open. */
export type Cause = { answers?: string };

/** A decision taken on the owner's behalf: what was decided, the option rejected, the record id it belongs to. */
export type OnBehalf = { what: string; alternative: string; about?: string };

/** One decision of a session, as `decisions.list` answers it; `onBehalf` only on one recorded by `decisions.record`. */
export type DecisionEntry = { at: string; card: FactoryCard; onBehalf?: OnBehalf };

const cause = (answers: string | undefined): Cause => (answers === undefined ? {} : { answers });

/** The wave's open notice (a notice that needs a ruling), only in one of `stages` when given. */
async function waveKey(file: WaveFile, stages?: readonly WaveStage[]): Promise<string | undefined> {
  const look = await lookWave(file.declaration.id);
  if (stages !== undefined && !stages.includes(look.view.stage)) return undefined;
  const notice = waveNotice({ ...look, events: file.events }, "");
  return notice !== null && notice.card.tone === "attention" ? notice.key : undefined;
}

/** The task's open notice; a task of a wave that does not build: its wave's. */
async function taskKey(view: TaskView): Promise<string | undefined> {
  if (view.wave !== null) {
    const file = await findWave(view.wave).catch(() => undefined);
    if (file !== undefined && file.fold.stage !== "building") return waveKey(file);
  }
  const notice = taskNotice(view, "");
  return notice !== null && notice.card.tone === "attention" ? notice.key : undefined;
}

/**
 * The cause of an action on task `id`. `asked`: only a task in `waiting_answer` or `blocked` is settled (null: not a
 * decision). A wave's pending task (no record yet) answers its wave's notice.
 */
export async function taskCause(id: string, asked = false): Promise<Cause | null> {
  const found = await findTaskOrPending(id);
  if (isPending(found)) return asked ? null : cause(await waveKey(await findWave(found.wave)));
  const view = await taskView(found);
  if (asked && view.state !== "waiting_answer" && view.state !== "blocked") return null;
  return cause(await taskKey(view));
}

/** The cause of an action on wave `id`. `stages`: only a wave in one of them is settled (null: not a decision). */
export async function waveCause(id: string, stages?: readonly WaveStage[]): Promise<Cause | null> {
  const file = await findWave(id);
  const answers = await waveKey(file, stages);
  if (stages !== undefined && answers === undefined) return null;
  return cause(answers);
}

/** The cause of `waves.message` on wave `id`: the orchestrator's open question. */
export async function orchestratorQuestionCause(id: string): Promise<Cause> {
  const file = await findWave(id);
  return cause(orchestratorQuestionKey(file.declaration.id, file.events));
}

/** The latest rejection or block among the waves of `plan` that list the contract `name`. */
export async function contractCause(plan: string, name: string): Promise<Cause> {
  let latest: { at: string; key: string } | undefined;
  for (const file of await listWaves({ plan })) {
    const fold = file.fold;
    if (fold.plan !== plan || !(fold.contracts ?? []).includes(name)) continue;
    if (fold.stage !== "blocked") continue;
    const key = await waveKey(file);
    const at = file.events.findLast((event) => event.kind === "stage")?.at ?? "";
    if (key !== undefined && (latest === undefined || at > latest.at)) latest = { at, key };
  }
  return cause(latest?.key);
}

export function decisionsPath(origin: string): string {
  if (origin === "" || origin === "." || origin === "..") throw new FactoryError("invalid", `"${origin}" is no session id`);
  return join(factoryHome(), "decisions", `${encodeURIComponent(origin)}.jsonl`);
}

const decision = record("decision", { describe: "a supervisor's decision as the card it was shown with", fields: {} });

const decisionsLog = (origin: string) => new Log(decision, decisionsPath(origin), {});

export async function appendDecision(origin: string, card: FactoryCard, onBehalf?: OnBehalf): Promise<void> {
  await decisionsLog(origin).event(onBehalf === undefined ? { card } : { card, onBehalf }, `supervisor:${origin}`);
}

/** The decisions of `origin` in the order they were taken; none without a log. */
export async function readDecisions(origin: string): Promise<DecisionEntry[]> {
  const actions = await decisionsLog(origin).since(0);
  return actions
    .filter((action) => action.op === "event")
    .map((action) => {
      const onBehalf = action.data?.onBehalf as OnBehalf | undefined;
      const card = action.data?.card as FactoryCard;
      return onBehalf === undefined ? { at: action.at, card } : { at: action.at, card, onBehalf };
    });
}
