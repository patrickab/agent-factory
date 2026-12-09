/** Gate proofs: a branch's merge_gates proven in the background (`gates-prove.ts`). */
import { lineNotice, notice, proofCard } from "./cards.ts";
import { feature, REPO, spec } from "./feature.ts";
import type { Handlers } from "./feature.ts";
import { PROOF_HANDLERS, type ProofView } from "./gates-prove.ts";
import type { Notice } from "./notify.ts";

/** An ended or interrupted proof of a Pi session: key `proof:<id>:<event>`. */
function proofNotices(proofs: readonly ProofView[]): Notice[] {
  const notices: Notice[] = [];
  for (const proof of proofs) {
    if (proof.origin === null || (proof.state === "running" && !proof.interrupted)) continue;
    const event = proof.interrupted ? "interrupted" : proof.state;
    const what = event === "passed" ? "pass" : event === "flaky" ? "pass, flaky" : event === "failing" ? "fail" : "were interrupted";
    const title = `the gates of ${proof.branch} ${what}`;
    const tone = event === "failing" || event === "interrupted" ? "attention" : "quiet";
    const build = () => proofCard(proof, title, tone);
    const key = `proof:${proof.id}:${event}`;
    notices.push(tone === "quiet" ? lineNotice(key, proof.origin, title, build) : { ...notice(key, proof.origin, title, build), needsAnswer: true });
  }
  return notices;
}

export const GATES = feature({
  name: "gates",
  actions: {
    "gates.prove": spec(
      {
        summary: "Run a branch's merge_gates in the background before a wave is declared on it",
        help: [
          "- Runs on a fresh worktree of the branch's tip (hooks.after_create run); a failing step runs once more",
          "- Ends passed, flaky (passed on the rerun; the failing test names kept) or failing (the step, its output's tail and log path)",
          "- Reported to the calling Pi session when it ends or is interrupted; elsewhere watch it with tasks.wait {ids}",
          "- Answers `{proof}`: id, branch, state, steps, flaky, failing, running, interrupted",
          "- Refused: an empty branch; fails when its runner does not start",
        ].join("\n"),
      },
      { repo: REPO, branch: { type: "string", description: "Default: the branch checked out in the caller's cwd" } },
      ["repo"],
      true,
      (_params, result: { proof: ProofView }) => proofCard(result.proof, `proving the gates of ${result.proof.branch}`),
    ),
  },
  get handlers(): Handlers {
    return PROOF_HANDLERS;
  },
  notices: (items) => proofNotices(items as readonly ProofView[]),
});
