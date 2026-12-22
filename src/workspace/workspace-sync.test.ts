/**
 * `workspaces.sync` through the action against throwaway repos: what lands in the worktree, the conflict it reports
 * and clears, a tip that is not green (a real proof of a failing merge gate) and a released workspace.
 */
import { expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { WorkspaceView } from "../answers.ts";
import { callAction } from "../actions/namespaces.ts";
import { registerRepo } from "../base/settings.ts";
import { git, makeRepo, until, useCoreFixture } from "../task/core-test-kit.ts";
import { proofView } from "../wave/gates-prove.ts";
import { targetGate } from "../plan/sync-facts.ts";

useCoreFixture();

async function openWorkspace(): Promise<{ repo: string; workspace: WorkspaceView; path: string }> {
  const repo = makeRepo();
  await registerRepo(repo);
  const workspace = await callAction("workspaces.open", { repo, title: "fix the form" });
  return { repo, workspace, path: workspace.path! };
}

/** Commits `files` on the primary checkout's `main`; the new tip. */
function commitOnTarget(repo: string, files: Record<string, string>): string {
  for (const [file, text] of Object.entries(files)) writeFileSync(join(repo, file), text);
  git(repo, "add", "-A");
  git(repo, "commit", "--quiet", "-m", "target edit");
  return git(repo, "rev-parse", "main");
}

const sync = (id: string) => callAction("workspaces.sync", { id });
const view = (id: string) => callAction("workspaces.get", { id });

test("a green target commit merges into the worktree, its uncommitted work kept, base and behind moving", async () => {
  const { repo, workspace, path } = await openWorkspace();
  writeFileSync(join(path, "work.txt"), "work\n");
  const tip = commitOnTarget(repo, { "b.txt": "b\n" });
  expect((await view(workspace.id)).behind).toBe(1);

  const answer = await sync(workspace.id);

  expect(answer).toEqual({ merged: 1, base: tip, conflict: null, reinstalled: [] });
  expect(await view(workspace.id)).toMatchObject({ state: "open", base: tip, behind: 0 });
  expect(readFileSync(join(path, "b.txt"), "utf8")).toBe("b\n");
  expect(readFileSync(join(path, "work.txt"), "utf8")).toBe("work\n");
});

test("a file both sides changed holds markers and sets the conflict, which a sync after the markers are gone clears", async () => {
  const { repo, workspace, path } = await openWorkspace();
  writeFileSync(join(path, "a.txt"), "workspace a\n");
  commitOnTarget(repo, { "a.txt": "target a\n" });

  const conflicted = await sync(workspace.id);

  expect(conflicted.conflict).toEqual({ files: ["a.txt"], target: "main" });
  expect(readFileSync(join(path, "a.txt"), "utf8")).toContain("<<<<<<<");
  expect((await view(workspace.id)).state).toBe("conflict");

  writeFileSync(join(path, "a.txt"), "both a\n");
  const resolved = await sync(workspace.id);

  expect(resolved).toMatchObject({ merged: 0, conflict: null });
  expect(await view(workspace.id)).toMatchObject({ state: "open", conflict: null });
});

test("a branch whose own commits conflict with the target is reported in conflict without markers, its worktree untouched", async () => {
  const { repo, workspace, path } = await openWorkspace();
  writeFileSync(join(path, "a.txt"), "workspace a\n");
  git(path, "commit", "--quiet", "-am", "workspace edit");
  const head = git(path, "rev-parse", "HEAD");
  commitOnTarget(repo, { "a.txt": "target a\n" });

  const answer = await sync(workspace.id);

  expect(answer).toMatchObject({ merged: 0, conflict: { files: ["a.txt"], target: "main" } });
  expect(await view(workspace.id)).toMatchObject({ state: "conflict", conflict: { files: ["a.txt"] } });
  expect(git(path, "rev-parse", "HEAD")).toBe(head);
  expect(readFileSync(join(path, "a.txt"), "utf8")).toBe("workspace a\n");
});

test("a target tip that is not green merges nothing", async () => {
  const { repo, workspace, path } = await openWorkspace();
  const head = git(path, "rev-parse", "HEAD");
  const tip = commitOnTarget(repo, { "factory.yaml": 'merge_gates:\n  - [sh, -c, "exit 1"]\n' });

  const whileProven = await sync(workspace.id);
  const gate = await targetGate(repo, "main", tip, null, process.env);
  if (gate.state === "green") throw new Error("expected the tip's proof to run or fail");
  await until(async () => (await proofView(gate.proof)).state === "failing", 60_000);
  const afterFailing = await sync(workspace.id);

  expect([whileProven.merged, afterFailing.merged]).toEqual([0, 0]);
  expect(git(path, "rev-parse", "HEAD")).toBe(head);
  expect((await view(workspace.id)).behind).toBe(1);
});

test("a released workspace is refused", async () => {
  const { workspace } = await openWorkspace();
  await callAction("workspaces.release", { id: workspace.id });

  await expect(sync(workspace.id)).rejects.toMatchObject({ code: "refused" });
});
