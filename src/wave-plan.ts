/** The wave's part in its plan: landing a finished plan, the plan report. */
import { startApprovedPlan } from "./feature-brainstorm.ts";
import { planNameOf, readPlan } from "./feature-plans.ts";
import { card, type FactoryCard } from "./cards.ts";
import { planCard, writePlanReport } from "./feature-report.ts";
import { noteToSupervisor } from "./core-waves.ts";
import { MINORS_TASK, openMinorPoints } from "./feature-points.ts";
import { withLock } from "./lock.ts";
import { factoryHome, loadSettings, resolveSettings } from "./settings.ts";
import { WAVE_START_HANDLERS } from "./wave-start.ts";
import { join } from "node:path";
import { callFactoryTool } from "./factory-tool.ts";
import { errorText, FactoryError } from "./util.ts";
import { readWave, listWaves, waveFinal, type WaveFold } from "./waves.ts";
import { log } from "./wave-process.ts";

/**
 * The plan's last wave ended with a merge: `plans.finish` lands the plan; its landing with the plan's card, or its failure, reaches the supervisor as a note.
 * Before landing, the plan's open minor findings get one minors wave; the plan lands once it is final.
 * Once landed, the approval runs again: specifications of other repositories that waited on this store get their wave.
 */
export async function landFinishedPlan(fold: WaveFold): Promise<void> {
  // A plan store without `run/plan.md` (a bare contracts store) has nothing to land.
  const plan = fold.plan === null ? undefined : await readPlan(fold.plan);
  if (plan === undefined) return;
  const waves = (await listWaves(fold.repo)).filter((wave) => wave.declaration.plan === fold.plan);
  const isPlanEnded = waves.every((wave) => waveFinal(wave.fold.stage)) && waves.some((wave) => wave.fold.stage === "merged");
  // Once per plan end: a landing note newer than the last wave's end means it ran; an older one belongs to an earlier end.
  const events = waves.flatMap((wave) => wave.events);
  const endedAt = events.filter((event) => event.kind === "stage" && waveFinal(event.stage)).reduce((latest, event) => (event.at > latest ? event.at : latest), "");
  const isLandingNoted = events.some((event) => event.kind === "note" && (event.by === "plan" || event.by === "plan_failed") && event.at >= endedAt);
  if (!isPlanEnded || isLandingNoted) return;
  if (await declaresMinorsWave(fold, plan.store)) return;
  try {
    const { result } = await callFactoryTool({ action: "plans.finish", plan: fold.plan }, "supervisor", { origin: fold.origin ?? undefined });
    const { target, commit, alreadyLanded } = result as { target: string; commit: string; alreadyLanded: boolean };
    // Another wave's runner landed it while this one waited for the plan's lock.
    if (alreadyLanded) return;
    const landing = `plan ${plan.store} landed on ${target} at ${commit}`;
    let landingCard: FactoryCard;
    try {
      landingCard = await planCard(plan.store, { target, commit });
    } catch (error) {
      landingCard = card("plan", "quiet", landing, { text: `summary failed: ${errorText(error)}` });
    }
    await noteToSupervisor(fold.id, landing, null, "plan", landingCard);
  } catch (error) {
    await noteToSupervisor(fold.id, `plans.finish of ${fold.plan} did not land: ${errorText(error)}`, null, "plan_failed");
    return;
  }
  try {
    await startApprovedPlan(plan.brainstorm, planNameOf(plan.store), { origin: fold.origin ?? undefined });
  } catch (error) {
    await noteToSupervisor(fold.id, `plan ${fold.plan} landed, but its approval did not start the waiting specifications: ${errorText(error)}`, null, "plan_failed");
  }
}

/**
 * Declares the plan's minors wave (tag `<plan name>/minors`) when `fixMinors` is on, open minor points exist and the
 * store has no such wave yet; answers whether it did. A failed declaration is noted and the plan lands without it.
 */
async function declaresMinorsWave(fold: WaveFold, store: string): Promise<boolean> {
  const planName = planNameOf(store);
  const tag = `${planName}/minors`;
  const lock = join(factoryHome(), "locks", `minors-${encodeURIComponent(store)}`);
  return withLock(lock, `the minors wave of ${planName} is being declared`, Infinity, async () => {
    const isDeclared = (await listWaves()).some((wave) => wave.declaration.plan === store && wave.declaration.tag === tag);
    if (isDeclared || !resolveSettings([await loadSettings(fold.repo)]).fixMinors) return false;
    const minors = await openMinorPoints(store);
    if (minors.length === 0) return false;
    const list = minors.map((point) => `- [${point.id}] ${point.file ?? ""}${point.line === null ? "" : `:${point.line}`}: ${point.text} (wave ${point.wave})`).join("\n");
    const taskRequest = `The plan's reviews kept these minor findings. Fix the valid ones. For each one you do not fix, call \`factory_note\` with \`kind: "left"\`, its id (in brackets) as \`point\` and why as \`text\`.\n\n${list}`;
    const title = `fix: the minor findings of plan ${planName}`;
    const params = {
      repo: fold.repo,
      tag,
      title,
      request: "Fix of minor findings: reject only for a blocker or major finding.",
      plan: store,
      tasks: [{ key: MINORS_TASK, title, request: taskRequest, model: "small" }],
    };
    try {
      await WAVE_START_HANDLERS["waves.start"](params, { cwd: undefined, signal: undefined, env: process.env, origin: fold.origin ?? undefined });
      return true;
    } catch (error) {
      await noteToSupervisor(fold.id, `the minors wave of plan ${planName} was not declared: ${errorText(error)}`, null, "plan_failed");
      return false;
    }
  });
}

/** The wave's plan as one document (`plans.get`'s card text); null for a store without a plan record. */
export async function wavePlanDocument(fold: WaveFold): Promise<string | null> {
  try {
    const { card } = await callFactoryTool({ action: "plans.get", plan: fold.plan }, "supervisor", { origin: fold.origin ?? undefined });
    return card.text as string;
  } catch (error) {
    if (error instanceof FactoryError && error.code === "not_found") return null;
    throw error;
  }
}

/** Rewrites the report of the wave's plan, if it has one; a failure is only logged, the next step writes it again. */
export async function rewritePlanReport(id: string): Promise<void> {
  try {
    const { fold } = await readWave(id);
    if (fold.plan !== null) await writePlanReport(fold.plan);
  } catch (error) {
    log(id, `rewriting the plan's report: ${errorText(error)}`);
  }
}
