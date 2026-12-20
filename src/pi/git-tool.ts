/**
 * A scout's read-only `git` tool: runs `git <args>` without a shell, for the history the read tools cannot see.
 * - Only read-only subcommands; `branch` only as a listing, `tag` only with `--list`, `remote` only bare or `-v`, `worktree` only as `worktree list`
 * - Refused as well: options that write a file or start a program, and shell metacharacters (no shell runs them,
 *   but a model that writes them expects chaining or redirection it does not get)
 * - A definition of the agent tool table (`agent-tools.ts`): it runs in the call's `cwd`, on Pi and on a thread
 */
import { arr, obj, str, type Static } from "@earendil-works/pi-schema";
import type { AgentTool, AgentToolResult } from "./agent-tools.ts";
import { agentChildEnv } from "./agent-values.ts";

const READ_ONLY_SUBCOMMANDS = ["log", "show", "diff", "blame", "grep", "rev-parse", "ls-files", "ls-tree", "cat-file", "branch", "tag", "worktree", "status", "remote", "for-each-ref", "ls-remote"];
const LIST_FLAGS = ["--list", "-l"];
const isListedWithFlag = (rest: readonly string[]) => rest.some((arg) => LIST_FLAGS.includes(arg));
/** `git branch` options that only select or format a listing; `-d`, `-m`, `-c` and the like are absent on purpose. */
const BRANCH_LISTING_OPTIONS = [
  "--list", "--all", "--remotes", "--contains", "--no-contains", "--merged", "--no-merged", "--points-at",
  "--verbose", "--show-current", "--sort", "--format", "--color", "--no-color", "--ignore-case",
];
const BRANCH_LISTING_SHORT_OPTIONS = /^-[alrvi]+$/;
const BRANCH_LISTING_TRIGGERS = ["-a", "-r", "-l", "--all", "--remotes", "--list", "--contains", "--show-current"];
const isBranchListingOption = (arg: string) =>
  BRANCH_LISTING_SHORT_OPTIONS.test(arg) || BRANCH_LISTING_OPTIONS.includes(arg.split("=")[0]);
/** A branch listing: a listing flag (also inside a cluster like `-ar`), and no option that writes. */
function isBranchListing(rest: readonly string[]): boolean {
  const options = rest.filter((arg) => arg.startsWith("-"));
  if (!options.every(isBranchListingOption)) return false;
  return options.some((arg) => BRANCH_LISTING_TRIGGERS.includes(arg.split("=")[0]) || /^-[a-z]*[alr][a-z]*$/.test(arg));
}
const isRemoteListing = (rest: readonly string[]) => rest.every((arg) => arg === "-v" || arg === "--verbose");
/** The subcommands that only list, and whether their arguments ask for a listing. */
const LIST_ONLY_SUBCOMMANDS: Record<string, (rest: readonly string[]) => boolean> = {
  branch: isBranchListing,
  tag: isListedWithFlag,
  remote: isRemoteListing,
  worktree: (rest) => rest[0] === "list",
};
/** `--output` writes a file; `--open-files-in-pager` (`-O` of grep) and `--upload-pack` (ls-remote) start a program. */
const WRITING_LONG_OPTIONS = ["--output", "--open-files-in-pager", "--upload-pack", "--exec"];
const SHELL_METACHARACTERS = /[;&|<>`\n]|\$\(/;
const MAX_OUTPUT_CHARACTERS = 50_000;

const LIST_ONLY_TEXT = "branch only as a listing (--list, -a, -r, --contains), tag only with --list, remote only with -v, worktree only as worktree list";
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

/** A command's output for the model: `(no output)` when empty, cut at `MAX_OUTPUT_CHARACTERS`. */
export function limitedOutput(output: string): string {
  if (output.length === 0) return "(no output)";
  if (output.length <= MAX_OUTPUT_CHARACTERS) return output;
  return `${output.slice(0, MAX_OUTPUT_CHARACTERS)}\n[truncated at ${MAX_OUTPUT_CHARACTERS} characters: narrow the command]`;
}

const GIT_PARAMS = obj({ args: arr(str(), { description: "The arguments after `git`, the subcommand first" }) });

export const GIT_TOOL: AgentTool = {
  name: "git",
  label: "Git",
  description: `Run one read-only git command in the repository, e.g. args ["log", "--oneline", "-5", "--", "src/a.ts"]. No shell; ${ALLOWED_TEXT}.`,
  promptSnippet: "Read the git history: log, show, diff, blame, grep and other read-only git commands",
  parameters: GIT_PARAMS,
  async execute({ args }: Static<typeof GIT_PARAMS>, { cwd, signal }): Promise<AgentToolResult> {
    const refusal = gitRefusal(args);
    if (refusal !== null) return { text: `git: refused, nothing ran: ${refusal}`, isError: true };
    // GIT_OPTIONAL_LOCKS=0: `git status` does not refresh the index.
    const child = Bun.spawn(["git", ...args], { cwd, signal, stdout: "pipe", stderr: "pipe", stdin: "ignore", env: { ...agentChildEnv(), GIT_OPTIONAL_LOCKS: "0" } });
    const [stdout, stderr, exitCode] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
    if (exitCode !== 0) return { text: `git ${args[0]} exited with ${exitCode}: ${stderr.trim()}`, isError: true };
    return { text: limitedOutput(stdout), isError: false };
  },
};
