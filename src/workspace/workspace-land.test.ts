import { expect, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { WorkspaceView } from "../answers.ts";
import { callAction } from "../actions/namespaces.ts";
import { lockHeld } from "../base/lock.ts";
import { factoryHome } from "../base/settings.ts";
import { lookPiSlots } from "../pool/pi-slots.ts";
import { git, registeredRepo, until, useCoreFixture } from "../task/core-test-kit.ts";
import { landJob, recordLandIntent } from "./workspace-land.ts";
import { findWorkspace, updateWorkspace, type WorkspaceRecord } from "./workspaces.ts";

useCoreFixture();

const LAND_TIMEOUT_MS = 90_000;
const TEST_TIMEOUT_MS = 120_000;

const open = (repo: string): Promise<WorkspaceView> => callAction("workspaces.open", { repo, title: "add b" });
const commitCount = (repo: string): number => Number(git(repo, "rev-list", "--count", "main"));

/** The record once the workspace's land job ended: its runner gives the lock up last. */
async function landEnded(id: string): Promise<WorkspaceRecord> {
  await until(async () => !(await lockHeld(landJob.files(id).lock)), LAND_TIMEOUT_MS);
  return findWorkspace(id);
}

async function land(workspace: WorkspaceView): Promise<WorkspaceRecord> {
  const landing = await callAction("workspaces.land", { id: workspace.id });
  expect(landing.state).toBe("landing");
  return landEnded(workspace.id);
}

function commitOnMain(repo: string, file: string, content: string): void {
  writeFileSync(join(repo, file), content);
  git(repo, "add", "-A");
  git(repo, "commit", "-qm", `chore: ${file} on main`);
}

test(
  "open changes land as one commit on the target with the committer's message, the workspace landed and released",
  async () => {
    process.env.FAKE_COMMIT_ANSWER = "feat(b): add b and c\n\n- b and c are new";
    const repo = await registeredRepo();
    const workspace = await open(repo);
    const path = workspace.path!;
    writeFileSync(join(path, "c.txt"), "c\n");
    git(path, "add", "c.txt");
    git(path, "commit", "-qm", "wip");
    writeFileSync(join(path, "b.txt"), "b\n");

    const landed = await land(workspace);

    expect(commitCount(repo)).toBe(2);
    expect(git(repo, "log", "-1", "--format=%s", "main")).toBe("feat(b): add b and c");
    expect(git(repo, "show", "main:b.txt")).toBe("b");
    expect(git(repo, "show", "main:c.txt")).toBe("c");
    expect(landed).toMatchObject({ state: "landed", path: null, lastLand: { ok: true, commit: git(repo, "rev-parse", "main") } });
    expect((await lookPiSlots()).slots.every(({ owner }) => owner === null)).toBe(true);
  },
  TEST_TIMEOUT_MS,
);

const refusals: [string, "empty" | "conflict" | "gates", (repo: string, path: string) => Record<string, string>, string | null][] = [
  ["no change", "empty", () => ({}), null],
  ["a change conflicting with the target", "conflict", (repo, path) => {
    writeFileSync(join(path, "a.txt"), "mine\n");
    commitOnMain(repo, "a.txt", "theirs\n");
    return { "a.txt": "mine\n" };
  }, null],
  ["a failing gate", "gates", (_repo, path) => {
    writeFileSync(join(path, "b.txt"), "b\n");
    return { "b.txt": "b\n" };
  }, 'gates: [["sh", "-c", "exit 3"]]\n'],
];

test.each(refusals)(
  "%s is refused %s, the worktree's files as before and the workspace open",
  async (_case, reason, change, factoryYaml) => {
    const repo = await registeredRepo();
    if (factoryYaml !== null) commitOnMain(repo, "factory.yaml", factoryYaml);
    const workspace = await open(repo);
    const files = change(repo, workspace.path!);
    const mainBefore = git(repo, "rev-parse", "main");

    const refused = await land(workspace);

    expect(refused).toMatchObject({ state: "open", path: workspace.path, lastLand: { ok: false, reason } });
    for (const [file, content] of Object.entries(files)) expect(readFileSync(join(workspace.path!, file), "utf8")).toBe(content);
    expect(git(repo, "rev-parse", "main")).toBe(mainBefore);
  },
  TEST_TIMEOUT_MS,
);

test(
  "a workspace whose sync's conflict markers are left is refused conflict and stays in conflict, its files as before",
  async () => {
    const repo = await registeredRepo();
    const workspace = await open(repo);
    const marked = "<<<<<<< ours\nmine\n=======\ntheirs\n>>>>>>> main\n";
    writeFileSync(join(workspace.path!, "a.txt"), marked);
    const conflict = { files: ["a.txt"], target: git(repo, "rev-parse", "main") };
    await updateWorkspace(workspace.id, (record) => ({ ...record, state: "conflict", conflict }));

    const refused = await land(workspace);

    expect(refused).toMatchObject({ state: "conflict", conflict, lastLand: { ok: false, reason: "conflict" } });
    expect(readFileSync(join(workspace.path!, "a.txt"), "utf8")).toBe(marked);
    expect(git(workspace.path!, "rev-parse", "HEAD")).toBe(conflict.target);
  },
  TEST_TIMEOUT_MS,
);

test(
  "a land resumed after its job died, the target already at its intended commit, ends landed without a second commit",
  async () => {
    const repo = await registeredRepo();
    const workspace = await open(repo);
    const path = workspace.path!;
    writeFileSync(join(path, "b.txt"), "b\n");
    git(path, "add", "b.txt");
    git(path, "commit", "-qm", "feat: add b");
    const before = git(repo, "rev-parse", "main");
    const commit = git(path, "rev-parse", "HEAD");
    git(repo, "merge", "-q", "--ff-only", commit);
    await updateWorkspace(workspace.id, (record) => ({ ...record, state: "landing" }));
    await recordLandIntent(workspace.id, { commit, before });

    await callAction("workspaces.get", { id: workspace.id });
    const landed = await landEnded(workspace.id);

    expect(landed).toMatchObject({ state: "landed", path: null, lastLand: { ok: true, commit } });
    expect(commitCount(repo)).toBe(2);
    expect(git(repo, "rev-parse", "main")).toBe(commit);
  },
  TEST_TIMEOUT_MS,
);

test(
  "a land resumed whose finishing throws after the target holds the intent's commit stays landing: not refused, its intent kept",
  async () => {
    const repo = await registeredRepo();
    const workspace = await open(repo);
    const path = workspace.path!;
    writeFileSync(join(path, "b.txt"), "b\n");
    git(path, "add", "b.txt");
    git(path, "commit", "-qm", "feat: add b");
    const commit = git(path, "rev-parse", "HEAD");
    git(repo, "merge", "-q", "--ff-only", commit);
    await updateWorkspace(workspace.id, (record) => ({ ...record, state: "landing" }));
    // A `before` the repository does not hold: the resume's read of the files at it throws.
    await recordLandIntent(workspace.id, { commit, before: "0".repeat(40) });

    await callAction("workspaces.get", { id: workspace.id });
    const ended = await landEnded(workspace.id);

    expect(ended).toMatchObject({ state: "landing", lastLand: null });
    expect(existsSync(join(factoryHome(), "workspace-lands", `${workspace.id}.intent.json`))).toBe(true);
  },
  TEST_TIMEOUT_MS,
);

test(
  "a land that failed for another reason than its markers keeps the conflict of a workspace in conflict",
  async () => {
    const repo = await registeredRepo();
    const workspace = await open(repo);
    const conflict = { files: ["a.txt"], target: "main" };
    await updateWorkspace(workspace.id, (record) => ({ ...record, state: "conflict", conflict, path: join(workspace.path!, "missing") }));

    const failed = await land(workspace);

    expect(failed).toMatchObject({ state: "conflict", conflict, lastLand: { ok: false, reason: "failed" } });
  },
  TEST_TIMEOUT_MS,
);
