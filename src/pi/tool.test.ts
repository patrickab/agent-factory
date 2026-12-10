/** The Pi factory tool through its child call (`bun src/cli.ts <action> - --tool`) and `factoryCall` (`--call`) on the real core. */
import { beforeEach, expect, test } from "bun:test";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { callAction } from "../core.ts";
import { makeRepo, TASK_ENTRY, useCoreFixture } from "../task/core-test-kit.ts";
import { factoryToolError } from "../views/agent-view.ts";
import { callFactoryTool } from "../actions/factory-tool.ts";
import type { TaskView } from "../task/task-views.ts";
import { ASSIGNMENT_ENV } from "./agent-values.ts";
import { FactoryError } from "../base/util.ts";
import { factoryCall, registerFactoryTool } from "./tool.ts";

useCoreFixture();
// The suite may run inside a factory pi: only the session's branch says whether a call is a task session's.
beforeEach(() => delete process.env[ASSIGNMENT_ENV]);

type Execute = (id: string, params: unknown, signal: AbortSignal | undefined, onUpdate: undefined, ctx: unknown) => Promise<any>;

/** The registered factory tool, called from a session `sessionId` in `cwd` whose branch is `branch`. */
function factoryTool(cwd: string, sessionId = "test-session", branch: unknown[] = []) {
  let execute: Execute | undefined;
  registerFactoryTool({ registerTool: (tool: { execute: Execute }) => (execute = tool.execute) } as unknown as ExtensionAPI);
  const ctx = { cwd, sessionManager: { getSessionId: () => sessionId, getBranch: () => branch } };
  return (params: unknown, signal?: AbortSignal) => execute!("call", params, signal, undefined, ctx);
}

test.each([
  ["a reading action that succeeds", { action: "tasks.list" }],
  ["a reading action that fails", { action: "tasks.get", id: "no-such-task" }],
])("%s answers what callFactoryTool gives", async (_name, params) => {
  const repo = makeRepo();
  const options = { cwd: repo, origin: "test-session" };
  const expected = await callFactoryTool(params, "supervisor", options).then(
    ({ text, result, card }) => ({ content: [{ type: "text", text }], details: { result, card } }),
    (error: unknown) => ({ content: [{ type: "text", text: factoryToolError(error) }], details: undefined, isError: true }),
  );
  expect(await factoryTool(repo)(params)).toEqual(expected);
});

test("the session is the origin of a started task", async () => {
  const answer = await factoryTool(makeRepo(), "tool-session")({ action: "tasks.start", title: "feat: add b", request: "add b.txt" });
  const task = answer.details.result as TaskView;
  const read = (await callAction("tasks.get", { id: task.id })) as TaskView;
  expect(read.origin).toBe("tool-session");
});

test("a task session is offered no mutating action", async () => {
  const repo = makeRepo();
  const call = factoryTool(repo, "test-session", [TASK_ENTRY]);
  expect((await call({ action: "tasks.start", title: "feat: add b", request: "add b.txt" })).isError).toBe(true);
  expect(((await callAction("tasks.list", {})) as { tasks: unknown[] }).tasks).toHaveLength(0);
  expect((await call({ action: "tasks.list" })).isError).toBeUndefined();
});

test("an abort ends a waiting call", async () => {
  process.env.FAKE_PI_HOLD = "1";
  const repo = makeRepo();
  const call = factoryTool(repo);
  const started = await call({ action: "tasks.start", title: "feat: add b", request: "add b.txt" });
  const task = started.details.result as TaskView;
  const abort = new AbortController();
  const waiting = call({ action: "tasks.wait", ids: [task.id], timeoutMs: 60_000 }, abort.signal);
  setTimeout(() => abort.abort(), 500);
  expect((await waiting).isError).toBe(true);
}, 20_000);

test("factoryCall answers an action's result, and a refused action throws a FactoryError with the core's code", async () => {
  const repo = makeRepo();
  await callAction("settings.set", { repo, settings: { maxRounds: 3 } });
  expect(await factoryCall("settings.get", { repo }, { cwd: repo })).toEqual(await callAction("settings.get", { repo }));
  const coreError = await callAction("tasks.get", { id: "no-such-task" }).catch((error: FactoryError) => error);
  const childError = await factoryCall("tasks.get", { id: "no-such-task" }, { cwd: repo }).catch((error: unknown) => error);
  expect(childError).toBeInstanceOf(FactoryError);
  expect((childError as FactoryError).code).toBe((coreError as FactoryError).code);
});
