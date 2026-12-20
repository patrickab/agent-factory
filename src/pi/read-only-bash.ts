/**
 * The read-only guard of `bash` for the roles that never write (reviewers, orchestrator, architect, scout): a command
 * that writes is refused before it runs, naming the rule it breaks (`bashRefusal`).
 * - Every simple command of the line is checked (`&&`, `;`, `|`, `$(...)`, `bash -c "..."`, `xargs`, `find -exec`)
 * - Reads, searches, tests and type checks pass; they may write caches
 * - A guard against a slip, not a sandbox: an odd read-only command may be refused, and the worktree check after a
 *   reviewer's or orchestrator's run is what holds the rule
 * - On Pi the guard blocks Pi's own `bash`; a thread of a read-only role has no built-in bash and gets
 *   `READ_ONLY_BASH_TOOL` of the agent tool table (`agent-tools.ts`) instead: the same check, then the command in `cwd`
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { obj, str, type Static } from "@earendil-works/pi-schema";
import type { AgentTool, AgentToolResult } from "./agent-tools.ts";
import { agentChildEnv } from "./agent-values.ts";
import { gitRefusal, limitedOutput } from "./git-tool.ts";

/** `>` or `>>` to anything but `/dev/null` or a descriptor (`2>&1`); not the `>` of `=>`, `->` or `<>`. */
const WRITING_REDIRECTION = /(?<![=\-<>])>>?(?!>)(?!\s*(?:&|\/dev\/null\b))/;
const ANY_REDIRECTION = /[0-9&]*[<>]+&?\s*\S*/g;
const COMMAND_SEPARATORS = /&&|\|\||[|;&\n()`]|\$\(/;
const QUOTES_AND_ESCAPES = /["'\\]/g;

const FILE_WRITING_COMMANDS = ["rm", "rmdir", "mv", "cp", "mkdir", "touch", "chmod", "chown", "ln", "unlink", "truncate", "dd"];
const ELEVATING_COMMANDS = ["sudo", "doas"];
const IN_PLACE_EDITORS = ["sed", "perl"];
const PACKAGE_MANAGERS = ["npm", "pnpm", "yarn", "bun", "pip", "pip3", "uv", "cargo", "go", "gem", "apt", "apt-get", "brew", "dnf", "yum"];
const INSTALLING_SUBCOMMANDS = ["install", "i", "ci", "add", "remove", "rm", "uninstall", "update", "upgrade", "link", "unlink", "sync", "get"];
/** Commands that run the command after their own options; the value each option takes is skipped with it. */
const WRAPPERS: Record<string, readonly string[]> = {
  env: ["-u", "-C"],
  time: [],
  nohup: [],
  nice: ["-n"],
  command: [],
  exec: [],
  timeout: ["-s", "-k"],
  xargs: ["-n", "-P", "-L", "-I", "-d", "-s", "-E", "-a"],
  bash: [],
  sh: [],
  zsh: [],
};
/** Shell keywords before a command (`if git commit; then ...`). */
const SHELL_KEYWORDS = ["{", "}", "!", "if", "then", "else", "elif", "do", "while", "until"];
const FIND_EXEC_ACTIONS = ["-exec", "-execdir", "-ok", "-okdir"];
const GIT_GLOBAL_FLAGS = ["--no-pager", "-P"];

/** Why `command` is refused for a read-only role, or null when it only reads or checks. */
export function bashRefusal(command: string): string | null {
  const redirection = command.match(WRITING_REDIRECTION);
  if (redirection !== null) return `no output redirection to a file ("${redirection[0].trim()}"); redirect only to /dev/null or another descriptor`;
  const simpleCommands = command.replace(ANY_REDIRECTION, " ").split(COMMAND_SEPARATORS);
  for (const simpleCommand of simpleCommands) {
    const words = simpleCommand.replace(QUOTES_AND_ESCAPES, "").split(/\s+/).filter(Boolean);
    const refusal = commandRefusal(words);
    if (refusal !== null) return refusal;
  }
  return null;
}

/** Why the simple command `words` writes, looking through wrappers and shell keywords to the command they run. */
function commandRefusal(words: readonly string[]): string | null {
  const start = commandStart(words);
  const [name, ...args] = words.slice(start);
  if (name === undefined) return null;
  if (WRAPPERS[name] !== undefined) return commandRefusal(withoutWrapperOptions(name, args));
  if (ELEVATING_COMMANDS.includes(name)) return `nothing runs under ${name}`;
  if (FILE_WRITING_COMMANDS.includes(name)) return `no command that writes files ("${name}")`;
  if (name === "tee" && args.some((arg) => !arg.startsWith("-") && arg !== "/dev/null")) return `no tee to a file`;
  if (IN_PLACE_EDITORS.includes(name) && args.some(isInPlaceFlag)) return `no in-place edit ("${name} -i")`;
  if (name === "git") return gitCommandRefusal(args);
  if (name === "find") return findRefusal(args);
  if (PACKAGE_MANAGERS.includes(name) && isInstalling(args)) return `no package install or removal ("${name} ${firstArguments(args).join(" ")}")`;
  return null;
}

/** The index of the command word: after shell keywords and leading `NAME=value` assignments. */
function commandStart(words: readonly string[]): number {
  const isPrefix = (word: string) => SHELL_KEYWORDS.includes(word) || /^\w+=/.test(word);
  const start = words.findIndex((word) => !isPrefix(word));
  return start === -1 ? words.length : start;
}

/** The command a wrapper runs: its args after its options (and `timeout`'s duration). */
function withoutWrapperOptions(wrapper: string, args: readonly string[]): string[] {
  const valueOptions = WRAPPERS[wrapper];
  let index = 0;
  while (index < args.length && (args[index].startsWith("-") || /^\w+=/.test(args[index]))) {
    index += valueOptions.includes(args[index]) ? 2 : 1;
  }
  const isDurationNext = wrapper === "timeout" && index < args.length;
  return args.slice(isDurationNext ? index + 1 : index);
}

/** `-i`, `-i.bak`, `-pi`, `--in-place`: a short option cluster holding `i`, or the long form. */
function isInPlaceFlag(arg: string): boolean {
  const isShortCluster = arg.startsWith("-") && !arg.startsWith("--");
  return arg.startsWith("--in-place") || (isShortCluster && arg.slice(1).split(".")[0].includes("i"));
}

function gitCommandRefusal(args: readonly string[]): string | null {
  let index = 0;
  while (index < args.length) {
    if (args[index] === "-C") index += 2;
    else if (GIT_GLOBAL_FLAGS.includes(args[index]) || /^--(git-dir|work-tree)=/.test(args[index])) index += 1;
    else break;
  }
  const refusal = gitRefusal(args.slice(index));
  return refusal === null ? null : `only read-only git commands: ${refusal}`;
}

function findRefusal(args: readonly string[]): string | null {
  if (args.includes("-delete")) return `no find -delete`;
  const execIndex = args.findIndex((arg) => FIND_EXEC_ACTIONS.includes(arg));
  return execIndex === -1 ? null : commandRefusal(args.slice(execIndex + 1));
}

/** The first two arguments that are no option: `npm install`, `uv pip install`. */
const firstArguments = (args: readonly string[]): string[] => args.filter((arg) => !arg.startsWith("-")).slice(0, 2);
const isInstalling = (args: readonly string[]): boolean => firstArguments(args).some((arg) => INSTALLING_SUBCOMMANDS.includes(arg));

/** Refuses a `bash` call whose command writes, before it runs. */
export function guardReadOnlyBash(pi: ExtensionAPI): void {
  pi.on("tool_call", (event) => {
    if (event.toolName !== "bash") return undefined;
    const refusal = bashRefusal(String((event.input as { command?: unknown }).command));
    if (refusal === null) return undefined;
    return { block: true, reason: refusalText(refusal) };
  });
}

const refusalText = (refusal: string) =>
  `Refused by the read-only guard, nothing ran: ${refusal}. Never edit or create a file: your shell is for reading and checking.`;

const BASH_PARAMS = obj({ command: str({ description: "The command line, run by bash in the workspace" }) });

export const READ_ONLY_BASH_TOOL: AgentTool = {
  name: "bash",
  label: "Bash",
  description: "Run one bash command line in the workspace to read and check: a command that writes is refused before it runs. Answers stdout, then stderr.",
  promptSnippet: "Run a read-only shell command: read, search, test and type check",
  parameters: BASH_PARAMS,
  async execute({ command }: Static<typeof BASH_PARAMS>, { cwd, signal }): Promise<AgentToolResult> {
    const refusal = bashRefusal(command);
    if (refusal !== null) return { text: refusalText(refusal), isError: true };
    const child = Bun.spawn(["bash", "-c", command], { cwd, signal, stdout: "pipe", stderr: "pipe", stdin: "ignore", env: agentChildEnv() });
    const [stdout, stderr, exitCode] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
    const output = limitedOutput(stdout + stderr);
    if (exitCode !== 0) return { text: `${output}\n[exit code ${exitCode}]`, isError: true };
    return { text: output, isError: false };
  },
};
