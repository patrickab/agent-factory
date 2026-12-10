/**
 * The gates namespace: `gates.prove`, a branch's merge_gates proven in the background (`gates-prove.ts`), and the
 * notices of a proof that ended or was interrupted.
 */
import { action, namespace, nonEmpty, primaryOf, REPO } from "./action.ts";
import { lineNotice, notice, proofCard } from "../views/cards.ts";
import { proofView, startProof, type ProofView } from "../task/gates-prove.ts";
import { checkedOutBranch, git } from "../base/git.ts";
import { requireTarget } from "../task/launch.ts";
import type { Notice } from "../notify/notify.ts";
import { runCommand } from "../base/run.ts";
import { FactoryError } from "../base/util.ts";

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

export const GATES = namespace({
  name: "gates",
  actions: {
    "gates.prove": action({
      summary: "Run a branch's merge_gates in the background before a wave is declared on it",
      help: [
        "- Runs on a fresh worktree of the branch's tip (hooks.after_create run); a failing step runs once more",
        "- Ends passed, flaky (passed on the rerun; the failing test names kept) or failing (the step, its output's tail and log path)",
        "- Reported to the calling Pi session when it ends or is interrupted; elsewhere watch it with tasks.wait {ids}",
        "- Answers `{proof}`: id, branch, state, steps, flaky, failing, running, interrupted",
        "- Refused: an empty branch; fails when its runner does not start",
      ].join("\n"),
      params: { repo: REPO, branch: { type: "string", description: "Default: the branch checked out in the caller's cwd" } },
      required: ["repo"],
      mutates: true,
      run: async (params, { cwd, env, origin }) => {
        const repo = await primaryOf(params.repo, cwd);
        const given = params.branch === undefined ? undefined : nonEmpty(params.branch)?.trim();
        if (params.branch !== undefined && given === undefined) throw new FactoryError("invalid", "gates.prove: branch must not be empty");
        const branch = given ?? (await checkedOutBranch(runCommand, cwd));
        await requireTarget(repo, branch);
        const commit = await git(runCommand, repo, ["rev-parse", "--verify", `refs/heads/${branch}^{commit}`]);
        return { proof: await proofView(await startProof(repo, branch, commit, origin ?? null, env ?? process.env)) };
      },
      view: (result) => proofCard(result.proof, `proving the gates of ${result.proof.branch}`),
    }),
  },
  notices: (items) => proofNotices(items as readonly ProofView[]),
});
