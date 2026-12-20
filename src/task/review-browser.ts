/**
 * The reviewer's browser on the running preview: the values a review with a ready preview gets, the one
 * agent-browser command a `browser` tool call runs, and the close of the review's browser.
 * - A call reaches only the preview: every run carries the review's `--session` and the preview host as
 *   `--allowed-domains`; `open` takes only a URL of the preview's origin or a path resolved against it
 * - Only the commands of `BROWSER_COMMAND_OPTIONS`, each with its own options; any other `-` argument is refused,
 *   since agent-browser reads global flags (`--session`, `--cdp`, `--state`) anywhere on the line
 * - Screenshots go to the review's screenshot directory under a name picked here, never into the worktree; JPEG at
 *   agent-browser's default viewport width of 1280 px, which no allowed command changes
 * - The tool (`src/pi/agent-tools.ts`) reads the values at each call; the factory sets them per review
 */
import { readdirSync } from "node:fs";
import { join } from "node:path";
import type { Exec } from "../base/run.ts";
import { FactoryError } from "../base/util.ts";

export const REVIEW_PREVIEW_URL_VALUE = "FACTORY_REVIEW_PREVIEW_URL";
export const REVIEW_BROWSER_SESSION_VALUE = "FACTORY_REVIEW_BROWSER_SESSION";
export const REVIEW_SCREENSHOTS_VALUE = "FACTORY_REVIEW_SCREENSHOTS";

const AGENT_BROWSER = "agent-browser";
const COMMAND_TIMEOUT_MS = 60_000;
const MAX_OUTPUT_CHARS = 20_000;

/** Every command the reviewer may run, with the options it may take. */
export const BROWSER_COMMAND_OPTIONS = {
  open: [],
  back: [],
  forward: [],
  reload: [],
  click: [],
  dblclick: [],
  fill: [],
  type: [],
  press: [],
  hover: [],
  focus: [],
  check: [],
  uncheck: [],
  select: ["--by"],
  scroll: [],
  scrollintoview: [],
  snapshot: ["-i", "--interactive", "-d", "--depth", "-s", "--selector"],
  console: ["--clear"],
  errors: ["--clear"],
  screenshot: ["--full"],
  // `--fn` is absent on purpose: it runs JavaScript in the page.
  wait: ["--text", "-t", "--url", "-u", "--load", "-l", "--state"],
} as const satisfies Record<string, readonly string[]>;
export type BrowserCommand = keyof typeof BROWSER_COMMAND_OPTIONS;
export const BROWSER_COMMANDS = Object.keys(BROWSER_COMMAND_OPTIONS) as BrowserCommand[];

export interface BrowserCall {
  command: BrowserCommand;
  args?: string[];
}

/** Reads one agent value of the current review. */
export type ReviewValue = (name: string) => string | undefined;

const refused = (message: string) => new FactoryError("refused", message);

function requiredReviewValue(value: ReviewValue, name: string): string {
  const found = value(name);
  if (!found) throw new Error(`the review has a preview but no ${name}`);
  return found;
}

/** The first argument that is an option `command` does not take, or undefined. */
function refusedOption(command: BrowserCommand, args: readonly string[]): string | undefined {
  const allowed: readonly string[] = BROWSER_COMMAND_OPTIONS[command];
  return args.find((arg) => arg.startsWith("-") && !allowed.includes(arg.split("=")[0]));
}

/** `target` as an absolute URL of the preview's origin; refused for any other origin. */
function previewUrlOf(target: string | undefined, previewUrl: URL): string {
  if (target === undefined) throw refused("open needs a URL or a path of the preview");
  let resolved: URL;
  try {
    resolved = new URL(target, previewUrl);
  } catch {
    throw refused(`"${target}" is no URL or path`);
  }
  if (resolved.origin !== previewUrl.origin) throw refused(`open reaches only the preview's origin ${previewUrl.origin}, not ${resolved.origin}`);
  return resolved.href;
}

/** The next free screenshot path of the review's screenshot directory. */
function nextScreenshotPath(directory: string): string {
  const taken = readdirSync(directory).length;
  return join(directory, `screenshot-${taken + 1}.jpg`);
}

/** Runs one reviewer browser call on the preview; refused before agent-browser runs when it would leave it. */
export async function runReviewBrowser(call: BrowserCall, value: ReviewValue, exec: Exec, cwd: string): Promise<{ text: string; isError: boolean }> {
  const previewUrlText = value(REVIEW_PREVIEW_URL_VALUE);
  if (!previewUrlText) throw refused("no preview runs for this review");
  const previewUrl = new URL(previewUrlText);
  const session = requiredReviewValue(value, REVIEW_BROWSER_SESSION_VALUE);
  const { command } = call;
  if (!Object.hasOwn(BROWSER_COMMAND_OPTIONS, command)) throw refused(`"${command}" is not allowed; allowed: ${BROWSER_COMMANDS.join(", ")}`);
  const args = call.args ?? [];
  const option = refusedOption(command, args);
  if (option !== undefined) {
    const allowed = BROWSER_COMMAND_OPTIONS[command];
    throw refused(`${command} takes no option "${option}"${allowed.length ? `; its options: ${allowed.join(", ")}` : ""}; a value starting with "-" is refused too`);
  }

  let commandArgs = args;
  let screenshotPath: string | undefined;
  if (command === "open") {
    if (args.length !== 1) throw refused("open takes exactly one URL or path");
    commandArgs = [previewUrlOf(args[0], previewUrl)];
  } else if (command === "snapshot") {
    commandArgs = ["-c", ...args];
  } else if (command === "screenshot") {
    if (args.some((arg) => arg !== "--full")) throw refused("screenshot takes only --full; the tool picks the path");
    screenshotPath = nextScreenshotPath(requiredReviewValue(value, REVIEW_SCREENSHOTS_VALUE));
    commandArgs = [...args, screenshotPath];
  }

  const argv = [
    AGENT_BROWSER,
    "--session", session,
    "--allowed-domains", previewUrl.hostname,
    "--max-output", String(MAX_OUTPUT_CHARS),
    "--screenshot-format", "jpeg",
    command,
    ...commandArgs,
  ];
  const result = await exec(argv, { cwd, timeoutMs: COMMAND_TIMEOUT_MS });
  const isError = result.exitCode !== 0;
  const output = result.output.trim().slice(-MAX_OUTPUT_CHARS);
  const text = screenshotPath !== undefined && !isError ? `Screenshot: ${screenshotPath}` : output;
  return { text: text || (isError ? `agent-browser ${command} failed` : "done"), isError };
}

/** Closes the browser of `session`; agent-browser exits 0 also when none runs. */
export async function closeReviewBrowser(exec: Exec, session: string): Promise<void> {
  const result = await exec([AGENT_BROWSER, "--session", session, "close"], { cwd: process.cwd(), timeoutMs: COMMAND_TIMEOUT_MS });
  if (result.exitCode !== 0) throw new Error(`agent-browser close of session ${session} failed: ${result.output.trim().slice(-500)}`);
}
