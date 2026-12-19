/** A task session at its output stop limit, through the hooks `index.ts` registers, against a fake `pi`/`ctx` on a throwaway repo. */
import { afterAll, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import factory from "./index.ts";
import { restoreEnv, TASK_AGENTS } from "../task/core-test-kit.ts";
import { OUTPUT_LIMIT_REASON, OUTPUT_STOP_TYPE } from "../task/output-limits.ts";

const savedEnv = { ...process.env };
afterAll(() => restoreEnv(savedEnv));
process.env.GIT_CONFIG_GLOBAL = "/dev/null";
process.env.GIT_CONFIG_SYSTEM = "/dev/null";
const scratch = realpathSync(mkdtempSync(join(tmpdir(), "factory-output-limits-test-")));
process.env.PI_CODING_AGENT_DIR = join(scratch, "agent");
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

function worktreeWithTask(): string {
  const repo = join(scratch, "repo");
  const git = (...args: string[]) => execFileSync("git", ["-C", repo, ...args], { stdio: "ignore" });
  execFileSync("git", ["init", "--quiet", "--initial-branch", "main", repo], { stdio: "ignore" });
  git("config", "user.name", "Factory Test");
  git("config", "user.email", "factory@test.invalid");
  writeFileSync(join(repo, "factory.yaml"), "gates: []\n");
  git("add", "-A");
  git("commit", "--quiet", "-m", "base");
  return repo;
}

type Handler = (event: any, ctx: any) => unknown;

/** A Pi session whose branch holds a blocked task with a stop limit of 100 output tokens; `branch` is what Pi persisted. */
function session(cwd: string) {
  const handlers = new Map<string, Handler>();
  const settings = { branch: "main", maxRounds: 3, outputReportTokens: 0, outputStopTokens: 100 };
  const task = { title: "Add a", request: "add a", settings, agents: TASK_AGENTS, branch: "main", mainBranch: "main", baseSha: "x" };
  const branch: Record<string, unknown>[] = [
    { type: "custom", customType: "factory-task", data: task },
    { type: "custom", customType: "factory-round", data: { round: 1, trigger: "start" } },
    { type: "custom", customType: "factory-state", data: { state: "blocked", round: 1, reason: "max_rounds: gates" } },
  ];
  const pi = {
    registerCommand: () => undefined,
    registerMessageRenderer: () => undefined,
    registerEntryRenderer: () => undefined,
    registerShortcut: () => undefined,
    registerTool: () => undefined,
    on: (name: string, handler: Handler) => handlers.set(name, handler),
    appendEntry: (customType: string, data: unknown) => branch.push({ type: "custom", customType, data }),
    sendUserMessage: () => undefined,
    sendMessage: () => undefined,
    setModel: async () => true,
  };
  const ctx = {
    cwd,
    isIdle: () => true,
    abort: () => undefined,
    hasPendingMessages: () => false,
    ui: { setStatus: () => undefined, notify: () => undefined },
    model: undefined,
    modelRegistry: { find: () => undefined },
    sessionManager: { getSessionId: () => "output-limits-session", getBranch: () => branch },
  };
  factory(pi as unknown as ExtensionAPI);
  const emit = (name: string, event: unknown = {}) => handlers.get(name)?.(event, ctx) as any;
  const assistant = (tokens: number, toolNames: string[]) =>
    branch.push({ type: "message", message: { role: "assistant", usage: { output: tokens }, content: [{ type: "text", text: "work" }, ...toolNames.map((name) => ({ type: "toolCall", id: name, name, arguments: {} }))] } });
  return { branch, emit, assistant };
}

test("at the stop limit the agent gets one handoff turn, its tool calls are refused and the task rests blocked with output limit", async () => {
  const pi = session(worktreeWithTask());
  await pi.emit("session_start");
  await pi.emit("input", { text: "do a", source: "rpc" });
  await pi.emit("before_agent_start", { messageType: "user", systemPromptOptions: { sections: {} } });

  pi.assistant(150, ["read"]);
  const stop = await pi.emit("turn_end", { outcome: "completed", toolResults: [{}], entries: [], continue: false });
  expect(stop.continue).toBe(true);
  expect(stop.entries).toEqual([expect.objectContaining({ type: "custom_message", customType: OUTPUT_STOP_TYPE })]);
  pi.branch.push(...stop.entries);

  expect(await pi.emit("tool_call", { toolName: "write", input: {} })).toMatchObject({ block: true, terminate: true });
  pi.assistant(50, ["write"]);
  expect(await pi.emit("turn_end", { outcome: "completed", toolResults: [{}], entries: [], continue: false })).toBeUndefined();

  const settle = await pi.emit("agent_before_settle", { outcome: "completed", entries: [], continue: false });
  expect(settle.continue).toBeUndefined();
  expect(settle.entries).toContainEqual(expect.objectContaining({ customType: "factory-state", data: expect.objectContaining({ state: "blocked", reason: OUTPUT_LIMIT_REASON }) }));
});
