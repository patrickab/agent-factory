/**
 * The proof gate of a wave: its tasks start only once the gate proof of its base passed (`proofGate`), and
 * `waves.retry` proves a failed or interrupted base again on the target's tip (`reproveWave`).
 * - The proofs themselves run in `gates-prove.ts`; the branch move is the queue's `cutWaveBranch` (`wave-queue.ts`)
 * - A plan wave's target is its plan's central branch: its proof links the plan store's dependencies
 */
import { baseProof, proofNeedsAttention, proofRests, proofView } from "./gates-prove.ts";
import type { RunnerEnv } from "../task/launch.ts";
import { errorText, FactoryError, oneLine, short } from "../base/util.ts";
import type { NewWaveEvent, WaveFold } from "./wave-record.ts";
import { cutWaveBranch } from "./wave-queue.ts";
import { planNameOf, storeDependencies } from "./wave-store.ts";

export type ProofGate = { state: "passed" } | { state: "running"; id: string } | { state: "failed"; detail: string };

/** Whether the wave's tasks may start: its gate proof (none, passed or flaky) passed, still runs, or failed. */
export async function proofGate(fold: Pick<WaveFold, "proof" | "target">): Promise<ProofGate> {
  if (fold.proof === undefined) return { state: "passed" };
  const proof = await proofView(fold.proof);
  if (!proofRests(proof)) return { state: "running", id: proof.id };
  if (!proofNeedsAttention(proof)) return { state: "passed" };
  const shown = `the gate proof ${short(proof.id)} of ${fold.target}`;
  if (proof.failing === null) return { state: "failed", detail: `${shown} was interrupted; waves.retry proves it again` };
  const { step, tail, log } = proof.failing;
  return { state: "failed", detail: `${shown} failed at ${step}: ${tail}\n(full output: ${log}); fix the target, then waves.retry` };
}

/**
 * `waves.retry` on a wave whose gate proof failed or was interrupted: its still empty branch moves to the target's
 * tip, which is proven again (`baseProof`). Resolves with the `proof` event for that tip; null when its proof is fine.
 */
export async function reproveWave(fold: WaveFold, env: RunnerEnv): Promise<NewWaveEvent | null> {
  if (fold.proof === undefined || !proofNeedsAttention(await proofView(fold.proof))) return null;
  let tip: string | null;
  try {
    tip = await cutWaveBranch(fold, []);
  } catch (error) {
    throw new FactoryError("failed", `its branch ${fold.branch} cannot move to ${fold.target}: ${oneLine(errorText(error))}`);
  }
  if (tip === null) throw new FactoryError("failed", `its branch ${fold.branch} cannot move to ${fold.target}`);
  const dependencies = fold.plan === null ? null : { plan: planNameOf(fold.plan), dependencies: await storeDependencies(fold.plan) };
  const proof = await baseProof(fold.repo, fold.target, tip, fold.origin, dependencies, env);
  return { kind: "proof", base: tip, ...(proof === null ? {} : { proof }) };
}
