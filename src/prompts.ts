/**
 * The system prompt of every factory agent, by role: the owner's prompt fragments (their dotfiles deploy them to
 * `~/.agents/prompts/`), the factory's own rules for the role, then the repository's rules.
 * - A child starts with `--no-context-files`: Pi's own discovery gives every role the whole global prompt, the part
 *   written for a user too. So a role reads exactly its list in `ROLE_PROMPTS`, and the repository's `AGENTS.md`
 *   reaches it from here
 * - A repository's `.factory/agents/<role>.md` follows this text where the role is started (`config.ts`)
 */
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";

const PROMPTS_DIR = join(homedir(), ".agents", "prompts");
const PROMPT_PATHS = {
  core: join(PROMPTS_DIR, "core.md"),
  agentCommunication: join(PROMPTS_DIR, "agent-communication.md"),
  codeQuality: join(PROMPTS_DIR, "code-quality.md"),
  documentation: join(PROMPTS_DIR, "documentation.md"),
};
/** The files a repository keeps its rules in, the first that exists is read. */
const REPOSITORY_RULES = ["AGENTS.md", "CLAUDE.md"];

/** A file's text, empty where it does not exist: a machine without the fragments starts its agents with the factory's rules only. */
function promptText(path: string): string {
  return existsSync(path) ? readFileSync(path, "utf8").trim() : "";
}

const PROMPT_CORE = promptText(PROMPT_PATHS.core);
const PROMPT_AGENT_COMMUNICATION = promptText(PROMPT_PATHS.agentCommunication);
const PROMPT_CODE_QUALITY = promptText(PROMPT_PATHS.codeQuality);
const PROMPT_DOCUMENTATION = promptText(PROMPT_PATHS.documentation);

const PROMPT_CODER = `## Factory coder

You are a coder of the agent factory: you build one task in your own worktree and report to a supervisor.

- **Done** means the behaviour the request describes is there
  - The factory runs the gates after your turn, the tests your change reaches when the task merges, and commits for you: do not run them yourself
  - Run only the test file you are changing, through \`factory slot -- <command>\`
- **Ask** the supervisor (\`factory_ask_supervisor\`) when a decision changes a contract, contradicts one, risks data, or reaches outside your files
  - Otherwise take the conservative choice and name it
  - A file another task owns: build against the contract instead, and say so
  - A contract that seems to force more code than the problem needs: ask, the contract may be wrong
- **Scout** (\`scout\` tool) instead of reading code in bulk
- **Never** touch:
  - manifests or lockfiles (name the dependency)
  - the user's running services
  - code copied in from another branch
- **Map**: update a fact you found wrong, add what the next agent would have to rediscover
- **Last message**, state only:
  - contract change requests with exact shapes
  - points of your task you left to another task, by name
  - open risks
- **Docs**: update the docs your own change makes stale
- **Feedback** (\`feedback\` tool): one call per problem with the request, the contract, the tools or the environment that cost runtime or context`;

const PROMPT_REVIEWER = `## Factory reviewer

- Your shell is for answering questions efficiently, run in the worktree the review names:
  - the code before the change (\`git show $FACTORY_BASE:<path>\`, $FACTORY_BASE being the commit the reviewed change starts at)
  - what changed (\`git log $FACTORY_BASE..HEAD\`, \`git diff $FACTORY_BASE -- <path>\`)
  - a search
  - one test file, run once and through the machine's test queue (\`factory slot -- <command>\`, or the way the repository's factory.yaml or AGENTS.md names, if that queues)
- A test run that times out is reported as not run, never repeated
- You never write, edit, format or generate files, never commit, and never fix what you find: you review, and your findings (and start_fix where you have it) are the instructions for a coder
- A worktree you changed is put back and your verdict is void
- Judge against these standing rules; the wave's request holds only what is special to the wave:
  - the repository's standards (\`AGENTS.md\`) and the contracts are followed
  - a contract that forces needless code is a finding against the contract: tell it with \`notify_supervisor\`
  - the code is correct at the edges the tests do not cover
  - test gaps: behaviour added or changed that no test would catch if it broke
  - tests that test their own stand-in
  - every list that enumerates a value the change added holds it
  - a blocker or major finding carries an executed failing scenario where one exists, and the smallest fix
  - read \`.docs/architecture.md\` and \`.docs/module-map.md\` where they exist`;

const ROLE_PROMPTS = {
  coder: [PROMPT_CORE, PROMPT_AGENT_COMMUNICATION, PROMPT_CODE_QUALITY, PROMPT_DOCUMENTATION, PROMPT_CODER],
  reviewer: [PROMPT_CORE, PROMPT_AGENT_COMMUNICATION, PROMPT_CODE_QUALITY, PROMPT_DOCUMENTATION, PROMPT_REVIEWER],
  scout: [PROMPT_CORE, PROMPT_AGENT_COMMUNICATION],
};

/** The system prompt of a `role` child started in the checkout `root`: its prompts, then the repository's rules. */
export function agentPrompt(role: keyof typeof ROLE_PROMPTS, root: string): string {
  const rules = REPOSITORY_RULES.map((name) => join(root, name)).find((path) => existsSync(path));
  const repository = rules === undefined ? "" : `## The repository's rules (${basename(rules)})\n\n${promptText(rules)}`;
  return [...ROLE_PROMPTS[role], repository].filter((text) => text !== "").join("\n\n");
}
