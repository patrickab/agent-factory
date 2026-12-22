/** `waitForTasks` over workspaces alone: it returns once none is landing or reviewing, and times out while one is. */
import { expect, test } from "bun:test";
import type { WorkspaceState, WorkspaceView } from "../answers.ts";
import { answerSamples } from "../views/view-fixtures.ts";
import { waitForTasks, watchedNothing } from "./wave-wait.ts";

const TIMEOUT_MS = 5_000;

function workspaceReader(state: { current: WorkspaceState }) {
  const sample: WorkspaceView = answerSamples()["workspaces.get"];
  return { ids: [sample.id], read: async (): Promise<WorkspaceView> => ({ ...sample, state: state.current }) };
}

test("a wait on a workspace in landing returns once its state leaves landing and reviewing, with its view", async () => {
  const state = { current: "landing" as WorkspaceState };
  const waiting = waitForTasks(watchedNothing, TIMEOUT_MS, undefined, workspaceReader(state));
  setTimeout(() => (state.current = "reviewing"), 50);
  setTimeout(() => (state.current = "open"), 100);
  const answer = await waiting;
  expect(answer).toMatchObject({ timedOut: false, attention: [], tasks: [], waves: [] });
  expect(answer.workspaces?.map((view) => view.state)).toEqual(["open"]);
});

test("a wait on a workspace that stays in landing times out with its view", async () => {
  const answer = await waitForTasks(watchedNothing, 100, undefined, workspaceReader({ current: "landing" }));
  expect(answer.timedOut).toBe(true);
  expect(answer.workspaces?.map((view) => view.state)).toEqual(["landing"]);
});

test("a wait that watches no workspace answers without a workspaces member", async () => {
  expect(await waitForTasks(watchedNothing, TIMEOUT_MS, undefined)).not.toHaveProperty("workspaces");
});
