/**
 * The release namespace: `release.status`, the factory's release against its repository's master, and
 * `release.promote`, which starts that promotion in the background (`wave/release-promotion.ts`).
 */
import { action, namespace, primaryOf, REPO } from "./action.ts";
import { promotionCard, releaseCard } from "../views/cards.ts";
import { releaseStatus, startPromotion } from "../wave/release-promotion.ts";

const FACTORY_REPO = { ...REPO, description: "A path inside the factory's own repository. Default: the current directory" };

export const RELEASE = namespace({
  name: "release",
  actions: {
    "release.status": action({
      summary: "Show whether the factory's release is behind its repository's master, and whether it can be promoted now",
      help: [
        "- Answers {current, promotedAt, master, behind, ahead, commits, running: {tasks, waves}, promoting, canPromote, lastPromotion}",
        "- current: the release's commit, null before the first promotion; promotedAt: when current was switched last",
        "- behind: current is not master's head; ahead: master's commits not in current; commits: the subjects of the newest 10",
        "- running: tasks and waves whose runner lives, on this machine; canPromote: behind, nothing running, no promotion running",
        "- lastPromotion: null or {repo, from, to, state: running | ok | failed, startedAt, endedAt, log, error}",
        "- Refused: repo is not the factory's repository (its master has no src/release.ts)",
      ].join("\n"),
      params: { repo: FACTORY_REPO },
      mutates: false,
      run: async (params, { cwd }) => releaseStatus(await primaryOf(params.repo, cwd)),
      view: (status) => releaseCard(status),
    }),
    "release.promote": action({
      summary: "Promote master's head to the factory's release in the background, as `bun run promote` does",
      help: [
        "- Runs the scenario tests, then switches the release; a failure leaves the current release",
        "- Answers the promotion running: {repo, from, to, state, startedAt, endedAt, log, error}; release.status shows its end",
        "- Open Pi sessions run the release they started with until /reload",
        "- Refused: a promotion runs, a task or wave runs, the release is master's head already, or repo is not the factory's repository",
      ].join("\n"),
      params: { repo: FACTORY_REPO },
      mutates: true,
      run: async (params, { cwd, env }) => startPromotion(await primaryOf(params.repo, cwd), env ?? process.env),
      view: (promotion) => promotionCard(promotion),
    }),
  },
});
