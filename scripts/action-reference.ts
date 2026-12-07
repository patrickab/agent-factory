// Prints the markdown action reference: every action of ACTIONS, grouped by feature, rendered by `agentActions`.
// It writes no file: the finish wave puts its output into README.md.
import { agentActions } from "../src/agent-view.ts";
import { ACTIONS } from "../src/core.ts";
import { FEATURES } from "../src/features.ts";

const sections = FEATURES.filter((entry) => Object.keys(entry.actions).length > 0).map((entry) => {
  const actions = Object.keys(entry.actions).map((name) => `\`\`\`text\n${agentActions(ACTIONS, name)}\n\`\`\``);
  return [`### ${entry.name}`, ...actions].join("\n\n");
});
process.stdout.write(`${sections.join("\n\n")}\n`);
