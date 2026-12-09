/**
 * A scout's read-only `git` tool: runs `git <args>` without a shell, for the history the read tools cannot see.
 * - Only read-only subcommands; `branch` and `tag` only with `--list`, `worktree` only as `worktree list`
 * - Refused as well: options that write a file or start a program, and shell metacharacters (no shell runs them,
 *   but a model that writes them expects chaining or redirection it does not get)
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { toolError, toolText } from "./tool.ts";
import { agentChildEnv } from "./agent-values.ts";

const READ_ONLY_SUBCOMMANDS = ["log", "show", "diff", "blame", "grep", "rev-parse", "ls-files", "ls-tree", "cat-file", "branch", "tag", "worktree", "status"];
const LIST_FLAGS = ["--list", "-l"];
const isListedWithFlag = (rest: readonly string[]) => rest.some((arg) => LIST_FLAGS.includes(arg));
/** The subcommands that only list, and whether their arguments ask for a listing. */
const LIST_ONLY_SUBCOMMANDS: Record<string, (rest: readonly string[]) => boolean> = {
  branch: isListedWithFlag,
  tag: isListedWithFlag,
  worktree: (rest) => rest[0] === "list",
};
/** `--output` writes a file; `--open-files-in-pager` (`-O` of grep) starts a program. */
const WRITING_LONG_OPTIONS = ["--output", "--open-files-in-pager"];
const SHELL_METACHARACTERS = /[;&|<>`\n]|\$\(/;
const MAX_OUTPUT_CHARACTERS = 50_000;

const LIST_ONLY_TEXT = "branch and tag only with --list, worktree only as worktree list";
const ALLOWED_TEXT = `allowed: ${READ_ONLY_SUBCOMMANDS.join(", ")} (${LIST_ONLY_TEXT})`;

/** Git accepts any unambiguous prefix of a long option, so a prefix of a writing one counts too. */
function isWritingOption(arg: string): boolean {
  if (arg.startsWith("-O")) return true;
  const name = arg.split("=")[0];
  const isLongOption = name.startsWith("--") && name.length > 2;
  return isLongOption && WRITING_LONG_OPTIONS.some((option) => option.startsWith(name));
}

/** Why `git <args>` is refused, or null when it is a read-only command. */
export function gitRefusal(args: readonly string[]): string | null {
  const [subcommand, ...rest] = args;
  if (subcommand === undefined) return `no git subcommand given; ${ALLOWED_TEXT}`;
  const metacharacterArg = args.find((arg) => SHELL_METACHARACTERS.test(arg));
  if (metacharacterArg !== undefined) return `"${metacharacterArg}" holds a shell metacharacter: no chaining, piping or redirection; pass one git command`;
  if (!READ_ONLY_SUBCOMMANDS.includes(subcommand)) return `"git ${subcommand}" is not read-only or not allowed; ${ALLOWED_TEXT}`;
  const isListing = LIST_ONLY_SUBCOMMANDS[subcommand];
  if (isListing !== undefined && !isListing(rest)) return `"git ${subcommand}" only lists: ${LIST_ONLY_TEXT}`;
  const writingOption = rest.find(isWritingOption);
  if (writingOption !== undefined) return `"${writingOption}" writes a file or starts a program`;
  return null;
}

export function registerGitTool(pi: ExtensionAPI): void {
  pi.registerTool({
    name: "git",
    label: "Git",
    description: `Run one read-only git command in the repository, e.g. args ["log", "--oneline", "-5", "--", "src/a.ts"]. No shell; ${ALLOWED_TEXT}.`,
    promptSnippet: "Read the git history: log, show, diff, blame, grep and other read-only git commands",
    parameters: {
      type: "object",
      required: ["args"],
      properties: { args: { type: "array", items: { type: "string" }, description: "The arguments after `git`, the subcommand first" } },
    },
    async execute(_toolCallId, params) {
      const { args } = params as { args: string[] };
      const refusal = gitRefusal(args);
      if (refusal !== null) return toolError(`git: refused, nothing ran: ${refusal}`);
      // GIT_OPTIONAL_LOCKS=0: `git status` does not refresh the index.
      const child = Bun.spawn(["git", ...args], { stdout: "pipe", stderr: "pipe", stdin: "ignore", env: { ...agentChildEnv(), GIT_OPTIONAL_LOCKS: "0" } });
      const [stdout, stderr, exitCode] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
      if (exitCode !== 0) return toolError(`git ${args[0]} exited with ${exitCode}: ${stderr.trim()}`);
      if (stdout.length <= MAX_OUTPUT_CHARACTERS) return toolText(stdout || "(no output)");
      return toolText(`${stdout.slice(0, MAX_OUTPUT_CHARACTERS)}\n[truncated at ${MAX_OUTPUT_CHARACTERS} characters: narrow the command]`);
    },
  });
}
