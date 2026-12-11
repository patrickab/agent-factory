#!/usr/bin/env bun
/**
 * `factory`: every core action (`core.ts`) on the command line. It only parses arguments, calls `callAction` and
 * prints the agent's text or, with `--json`, the full view.
 * `--tool` answers as the Pi factory tool (`callFactoryTool`): one JSON document on stdout, `{text, result, card}` or
 * `{error}` (the agent's line), so a session runs every call in the checkout's current code (`pi/tool.ts`); an
 * orchestrator's own wave comes from `ORCHESTRATOR_WAVE_ENV`, an agent value its pi passes on.
 * `--view` answers `{card, text}` for `{params, result}` on stdin, `--tool-spec` the `factory` tool's description and
 * schema for the role: the plugin renders and registers through them, importing no core module.
 * `--call` answers as `callAction` for the plugin (`factoryCall`): no role check, no view; one JSON line,
 * `{result}` or `{error: {code, message, detail?}}`. Exit codes of both: 0, 1, and 2 for `invalid`. Also
 * `factory actions`, `factory <action> --help`, `--help`, `--core-path` and `factory slot -- <command...>` (a command
 * holding a test slot, `test-slots.ts`).
 *
 * - A `FactoryError` goes to stderr as `factory: <code>: <message>`, exit 1 (`invalid`: exit 2)
 */
import { join } from "node:path";
import { agentError, factoryToolError } from "./views/agent-view.ts";
import { agentActions } from "./actions/action.ts";
import { ACTIONS, callAction, FactoryError } from "./core.ts";
import { actionView, callFactoryTool, factoryToolDescription, factoryToolParameters, hasView, offeredActions } from "./actions/factory-tool.ts";
import type { ToolRole } from "./agents/agent-roles.ts";
import { AGENT_ROLE_ENV } from "./agents/agent-roles.ts";
import { ORCHESTRATOR_WAVE_ENV } from "./wave/orchestrator.ts";
import { runInSlot } from "./pool/test-slots.ts";
import { errorText } from "./base/util.ts";

const USAGE = "usage: factory <action> [<json params> | -] [--json | --tool | --call] | factory actions [<name>] [--json] | factory <action> --help | factory slot -- <command...> | factory --core-path | factory --help";
const JSON_FLAG = "--json";
const TOOL_FLAG = "--tool";
const CALL_FLAG = "--call";
const VIEW_FLAG = "--view";

function helpText(): string {
  const lines = Object.entries(ACTIONS).map(([name, spec]) => `${name}  ${spec.summary}`);
  return [USAGE, ...lines].join("\n");
}

async function readParams(arg: string | undefined): Promise<unknown> {
  if (arg === undefined) return {};
  const text = arg === "-" ? await Bun.stdin.text() : arg;
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new FactoryError("invalid", `params are not valid JSON: ${errorText(error)}`);
  }
}

const asFactoryError = (error: unknown) => (error instanceof FactoryError ? error : new FactoryError("failed", errorText(error)));
const exitCodeOf = (error: unknown) => (error instanceof FactoryError && error.code === "invalid" ? 2 : 1);

function fail(error: unknown, json: boolean): number {
  const factoryError = asFactoryError(error);
  const text = json ? `${factoryError.code}: ${factoryError.message}` : agentError({ code: factoryError.code, message: factoryError.message, detail: factoryError.detail });
  process.stderr.write(`factory: ${text}\n`);
  return exitCodeOf(factoryError);
}

function printJson(value: unknown): void {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

/** `factory <action> [<params>] --tool`: the factory tool's answer or failure as one JSON document. */
async function toolCall(action: string, arg: string | undefined, signal: AbortSignal): Promise<number> {
  try {
    const params = await readParams(arg);
    const answer = await callFactoryTool({ ...(params as object), action }, (process.env[AGENT_ROLE_ENV] ?? "supervisor") as ToolRole, {
      cwd: process.cwd(),
      signal,
      origin: process.env.PI_SESSION_ID,
      wave: process.env[ORCHESTRATOR_WAVE_ENV],
    });
    process.stdout.write(`${JSON.stringify(answer)}\n`);
    return 0;
  } catch (error) {
    process.stdout.write(`${JSON.stringify({ error: factoryToolError(error) })}\n`);
    return exitCodeOf(error);
  }
}

/** `factory <action> [<params>] --call`: the action's result or error as one JSON line. */
async function plainCall(action: string, arg: string | undefined, signal: AbortSignal): Promise<number> {
  try {
    const params = await readParams(arg);
    const result = await callAction(action, params, { cwd: process.cwd(), signal, origin: process.env.PI_SESSION_ID });
    process.stdout.write(`${JSON.stringify({ result })}\n`);
    return 0;
  } catch (error) {
    const { code, message, detail } = asFactoryError(error);
    process.stdout.write(`${JSON.stringify({ error: { code, message, detail } })}\n`);
    return exitCodeOf(error);
  }
}

/** `factory <action> [<params>] --view`: the card and text of `{params, result}` as one JSON document. */
async function viewCall(action: string, arg: string | undefined): Promise<number> {
  try {
    const { params, result } = (await readParams(arg)) as { params: unknown; result: unknown };
    process.stdout.write(`${JSON.stringify(actionView(action, params, result))}\n`);
    return 0;
  } catch (error) {
    process.stdout.write(`${JSON.stringify({ error: factoryToolError(error) })}\n`);
    return exitCodeOf(error);
  }
}

/** `factory --tool-spec`: the description and schema of the `factory` tool offered to the role in `AGENT_ROLE_ENV`. */
function toolSpec(): number {
  const offered = offeredActions((process.env[AGENT_ROLE_ENV] ?? "supervisor") as ToolRole);
  printJson({ description: factoryToolDescription(offered), parameters: factoryToolParameters(offered) });
  return 0;
}

/** `factory actions [<name>] [--json]`. */
function actions(name: string | undefined, json: boolean): number {
  if (name !== undefined && !Object.hasOwn(ACTIONS, name)) return fail(new FactoryError("not_found", `no action ${name}`), json);
  if (json) printJson(name === undefined ? ACTIONS : ACTIONS[name as keyof typeof ACTIONS]);
  else process.stdout.write(`${agentActions(ACTIONS, name)}\n`);
  return 0;
}

/** `factory slot -- <command...>`. */
async function slot(args: string[]): Promise<number> {
  const argv = args[0] === "--" ? args.slice(1) : args;
  if (argv.length === 0) {
    process.stderr.write(`${USAGE}\n`);
    return 2;
  }
  try {
    return await runInSlot(argv);
  } catch (error) {
    process.stderr.write(`factory: slot: ${errorText(error)}\n`);
    return 127;
  }
}

async function main(args: string[]): Promise<number> {
  const [first, ...rest] = args;
  if (first === "--help" || first === "-h") {
    process.stdout.write(`${helpText()}\n`);
    return 0;
  }
  if (first === "--core-path") {
    process.stdout.write(`${join(import.meta.dirname, "core.ts")}\n`);
    return 0;
  }
  if (first === "--tool-spec") return toolSpec();
  if (first === "slot") return slot(rest);
  const json = rest.includes(JSON_FLAG);
  if (rest.includes("--help") || rest.includes("-h")) {
    if (first !== "actions") return actions(first, json);
    process.stdout.write(`${helpText()}\n`);
    return 0;
  }
  const tool = rest.includes(TOOL_FLAG);
  const call = rest.includes(CALL_FLAG);
  const view = rest.includes(VIEW_FLAG);
  const positional = rest.filter((arg) => arg !== JSON_FLAG && arg !== TOOL_FLAG && arg !== CALL_FLAG && arg !== VIEW_FLAG);
  if (first === undefined || positional.length > 1) {
    process.stderr.write(`${USAGE}\n`);
    return 2;
  }
  if (first === "actions") return actions(positional[0], json);
  // tasks.wait can block for an hour; Ctrl-C ends it through the abort signal the core honours.
  const abort = new AbortController();
  process.once("SIGINT", () => abort.abort());
  if (tool) return toolCall(first, positional[0], abort.signal);
  if (view) return viewCall(first, positional[0]);
  if (call) return plainCall(first, positional[0], abort.signal);
  try {
    const params = await readParams(positional[0]);
    const result = await callAction(first, params, { cwd: process.cwd(), signal: abort.signal, origin: process.env.PI_SESSION_ID });
    if (json || !hasView(first)) printJson(result);
    else process.stdout.write(`${actionView(first, params, result).text}\n`);
    return 0;
  } catch (error) {
    return fail(error, json);
  }
}

process.exitCode = await main(process.argv.slice(2));
