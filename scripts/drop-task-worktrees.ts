/**
 * One-time script: for every task record (`tasksDir()/*.json`) that holds a `worktree` key, commits the folder's
 * uncommitted changes on its branch, removes the folder through git (branches stay) and rewrites the record without the key.
 * A record whose commit or removal fails keeps its key; the script reports it and exits 1.
 * Runs once at the deploy of the pi-slots plan with no factory process running; the supervisor then deletes it in a commit.
 */
import { existsSync } from "node:fs";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { dropPackageSnapshots, git } from "../src/git.ts";
import { runCommand } from "../src/run.ts";
import { tasksDir } from "../src/tasks.ts";
import { writeAtomic } from "../src/util.ts";

let rewrittenCount = 0;
let failedCount = 0;

for (const fileName of (await readdir(tasksDir())).filter((name) => name.endsWith(".json"))) {
  const path = join(tasksDir(), fileName);
  const record = JSON.parse(await Bun.file(path).text()) as Record<string, unknown>;
  if (!("worktree" in record)) continue;
  try {
    const folder = String(record.worktree);
    const repo = String(record.repo);
    if (existsSync(folder)) {
      const changes = await git(runCommand, folder, ["status", "--porcelain", "--untracked-files=normal"]);
      if (changes !== "") {
        await git(runCommand, folder, ["add", "-A"]);
        await git(runCommand, folder, ["commit", "--no-verify", "-m", `chore: save uncommitted work of task ${record.title ?? record.id}`]);
      }
      await dropPackageSnapshots(runCommand, folder);
      await git(runCommand, repo, ["worktree", "remove", "--force", folder]);
      await git(runCommand, repo, ["worktree", "prune"]);
    }
    delete record.worktree;
    await writeAtomic(path, `${JSON.stringify(record, null, 2)}\n`);
    console.log(path);
    rewrittenCount++;
  } catch (error) {
    console.error(`${record.id}: ${error instanceof Error ? error.message : error}`);
    failedCount++;
  }
}
console.log(`rewritten: ${rewrittenCount}`);
if (failedCount > 0) {
  console.error(`failed: ${failedCount}`);
  process.exit(1);
}
