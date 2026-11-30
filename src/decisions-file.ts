/**
 * DECISIONS.md: the decision log of the repository's chain, rendered and committed on a plan's central branch before
 * it lands, so the target carries the decisions. The chain keeps the full history; the file holds no seq, at, by or reasons.
 */
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { byPriorityFirst, findChain, type Chain } from "./chain.ts";
import type { Plan } from "./feature-plans.ts";
import { commitFile } from "./git.ts";
import { runCommand } from "./run.ts";

export const DECISIONS_FILE = "DECISIONS.md";

type Decision = Awaited<ReturnType<Chain["logs"]["decision"]["state"]>>[number];

export function decisionsMarkdown(decisions: Decision[]): string {
  const sections = byPriorityFirst(decisions, "priority").map((decision) => {
    const links = [
      decision.closes_questions.length > 0 ? `Answers: ${decision.closes_questions.join(", ")}` : "",
      decision.ideas.length > 0 ? `Ideas: ${decision.ideas.join(", ")}` : "",
    ].filter(Boolean);
    const linksText = links.length > 0 ? `\n\n${links.join("\n")}` : "";
    return `## ${decision.title} (${decision.id})\n\n${decision.text}${linksText}`;
  });
  const header = "# Decisions\n\nGenerated from the decision log of the repository's chain when a plan lands; edit the decisions in the chain, not here.";
  return `${[header, ...sections].join("\n\n")}\n`;
}

/** Writes and commits DECISIONS.md on the plan's central branch; false without a chain or when it did not change. */
export async function commitDecisionsFile(plan: Plan): Promise<boolean> {
  const chain = findChain(plan.repo);
  if (!chain) return false;
  const decisions = await chain.logs.decision.state();
  await writeFile(join(plan.worktree, DECISIONS_FILE), decisionsMarkdown(decisions));
  return commitFile(runCommand, plan.worktree, DECISIONS_FILE, "docs: the repository's decisions");
}
