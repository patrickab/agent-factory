import { describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { caseDir, expectError, git, makeRepo, testPath, useCoreFixture } from "../task/core-test-kit.ts";
import { prepareSlotFolder, removeSlotFolder, type SlotCheckout } from "./pi-slots-folder.ts";

useCoreFixture();

const HOOK_MARKER = "hook-ran";

function commitAll(repo: string, message: string): string {
  git(repo, "add", "-A");
  git(repo, "commit", "--quiet", "-m", message);
  return git(repo, "rev-parse", "HEAD");
}

/** A primary `.venv` and a stand-in `agent-venv` first on PATH that writes a fresh `.venv` in its cwd. */
function withFakeAgentVenv(repo: string): void {
  mkdirSync(join(repo, ".venv", "bin"), { recursive: true });
  writeFileSync(join(repo, ".venv", "bin", "python"), "");
  chmodSync(join(repo, ".venv", "bin", "python"), 0o755);
  const bin = join(caseDir, "venv-bin");
  mkdirSync(bin);
  writeFileSync(join(bin, "agent-venv"), `#!/bin/sh\nmkdir -p .venv && touch .venv/pyvenv.cfg\n`);
  chmodSync(join(bin, "agent-venv"), 0o755);
  process.env.PATH = `${bin}:${testPath}`;
}

const slotDir = (): string => join(caseDir, "slot-1");

describe("prepareSlotFolder on a temp git repository", () => {
  const cases: { name: string; checkout: (commit: string) => SlotCheckout; attachedTo: string | null }[] = [
    { name: "a commit", checkout: (commit) => ({ commit }), attachedTo: null },
    { name: "a branch", checkout: () => ({ branch: "b" }), attachedTo: "b" },
  ];
  for (const { name, checkout, attachedTo } of cases) {
    test(`a reused folder ends at exactly ${name}`, async () => {
      const repo = makeRepo();
      writeFileSync(join(repo, ".gitignore"), "*.log\n.venv\nnode_modules\n");
      const target = commitAll(repo, "ignore logs");
      git(repo, "branch", "b");
      writeFileSync(join(repo, "a.txt"), "later\n");
      const later = commitAll(repo, "later");
      const dir = slotDir();
      git(repo, "worktree", "add", "--quiet", "--detach", dir, later);
      writeFileSync(join(dir, "a.txt"), "modified\n");
      writeFileSync(join(dir, "untracked.txt"), "x\n");
      writeFileSync(join(dir, "ignored.log"), "x\n");
      mkdirSync(join(dir, ".venv"));
      writeFileSync(join(dir, ".venv", "stale"), "x\n");
      mkdirSync(join(dir, "node_modules"));
      writeFileSync(join(dir, "node_modules", "kept"), "x\n");
      withFakeAgentVenv(repo);

      await prepareSlotFolder(repo, dir, checkout(target));

      expect(git(dir, "rev-parse", "HEAD")).toBe(target);
      const branch = attachedTo === null ? "" : git(dir, "symbolic-ref", "--short", "HEAD");
      expect(branch).toBe(attachedTo ?? "");
      expect(git(dir, "status", "--porcelain", "--ignored")).toBe("!! .venv/\n!! node_modules/");
      expect(readdirSync(join(dir, ".venv"))).toEqual(["pyvenv.cfg"]);
      expect(readFileSync(join(dir, "a.txt"), "utf8")).toBe("a\n");
    });
  }
});

describe("prepareSlotFolder", () => {
  const cases: { name: string; checkout: SlotCheckout }[] = [
    { name: "branch", checkout: { branch: "missing" } },
    { name: "commit", checkout: { commit: "0123456789abcdef0123456789abcdef01234567" } },
  ];
  for (const { name, checkout } of cases) {
    test(`a missing ${name} is not_found and registers no worktree`, async () => {
      const repo = makeRepo();
      await expectError(prepareSlotFolder(repo, slotDir(), checkout), "not_found");
      expect(git(repo, "worktree", "list", "--porcelain")).not.toContain(slotDir());
      expect(existsSync(slotDir())).toBe(false);
    });
  }
});

/** Stand-in `agent-subvol` first on PATH: clone copies, ensure and drop do nothing (drop leaves a plain directory). */
function withFakeAgentSubvol(): void {
  const bin = join(caseDir, "subvol-bin");
  mkdirSync(bin);
  writeFileSync(join(bin, "agent-subvol"), `#!/bin/sh\n[ "$1" = clone ] && exec cp -a "$2" "$3"\nexit 0\n`);
  chmodSync(join(bin, "agent-subvol"), 0o755);
  process.env.PATH = `${bin}:${testPath}`;
}

describe("prepareSlotFolder with stand-ins of the agent-subvol CLI", () => {
  test("node_modules follow the lockfile, after_create runs after each clone and not on a reused folder", async () => {
    withFakeAgentSubvol();
    const repo = makeRepo(false);
    writeFileSync(join(repo, "factory.yaml"), `gates: []\nhooks:\n  after_create:\n    - [sh, -c, "touch ${HOOK_MARKER}"]\n`);
    writeFileSync(join(repo, ".gitignore"), `node_modules\n${HOOK_MARKER}\n`);
    writeFileSync(join(repo, "bun.lock"), "v1\n");
    const first = commitAll(repo, "lock v1");
    mkdirSync(join(repo, "node_modules"));
    writeFileSync(join(repo, "node_modules", "version"), "v1\n");
    const dir = slotDir();
    const hookRan = (): boolean => existsSync(join(dir, HOOK_MARKER));
    const folderVersion = (): string => readFileSync(join(dir, "node_modules", "version"), "utf8");

    await prepareSlotFolder(repo, dir, { commit: first });
    expect(folderVersion()).toBe("v1\n");
    expect(hookRan()).toBe(true);

    writeFileSync(join(repo, "bun.lock"), "v2\n");
    const second = commitAll(repo, "lock v2");
    writeFileSync(join(repo, "node_modules", "version"), "v2\n");
    await prepareSlotFolder(repo, dir, { commit: second });
    expect(folderVersion()).toBe("v2\n");
    expect(hookRan()).toBe(true);

    await prepareSlotFolder(repo, dir, { commit: second });
    expect(folderVersion()).toBe("v2\n");
    expect(hookRan()).toBe(false);

    git(repo, "checkout", "--quiet", "-b", "other");
    writeFileSync(join(repo, "bun.lock"), "v3\n");
    const third = commitAll(repo, "lock v3");
    git(repo, "checkout", "--quiet", "main");
    await prepareSlotFolder(repo, dir, { commit: third });
    expect(hookRan()).toBe(true);
  });
});
