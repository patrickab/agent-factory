/** The scout's `git` tool refuses every command that is not read-only. */
import { expect, test } from "bun:test";
import { gitRefusal } from "./git-tool.ts";

const ALLOWED = [
  ["log", "--oneline", "-5", "--", "src/a.ts"],
  ["show", "HEAD~1:src/a.ts"],
  ["diff", "HEAD~2", "HEAD", "--stat"],
  ["blame", "-L", "10,20", "src/a.ts"],
  ["grep", "-n", "scoutPrompt"],
  ["rev-parse", "HEAD"],
  ["ls-files"],
  ["ls-tree", "HEAD", "src"],
  ["cat-file", "-p", "HEAD"],
  ["branch", "--list"],
  ["tag", "-l", "v*"],
  ["status", "--short"],
  ["worktree", "list"],
  ["log", "-G", "foo$"],
];

const REFUSED = [
  [],
  ...["commit", "push", "merge", "rebase", "reset", "checkout", "switch", "stash", "config", "worktree", "gc", "fetch", "pull", "clean", "rm", "add", "apply", "am", "cherry-pick", "revert", "notes", "update-ref"].map((subcommand) => [subcommand]),
  ["-c", "alias.x=!sh", "x"],
  ["branch", "new-branch"],
  ["branch", "-D", "main"],
  ["tag", "v1"],
  ["worktree", "add", "list"],
  ["log", "--output=/tmp/x"],
  ["diff", "--outp", "/tmp/x"],
  ["grep", "-O", "foo"],
  ["grep", "--open-files-in-pager=vi", "foo"],
  ["log", ";", "rm", "-rf", "."],
  ["log", "&&", "touch", "x"],
  ["log", "|", "sh"],
  ["log", ">", "out"],
  ["show", "$(touch x)"],
  ["show", "`touch x`"],
];

test("git commands: read-only ones pass, the rest is refused", () => {
  for (const args of ALLOWED) expect({ args, refusal: gitRefusal(args) }).toEqual({ args, refusal: null });
  for (const args of REFUSED) expect({ args, refused: gitRefusal(args) !== null }).toEqual({ args, refused: true });
});
