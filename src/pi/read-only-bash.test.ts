/** The read-only guard of `bash`: reads, searches, tests and type checks pass, a command that writes is refused. */
import { expect, test } from "bun:test";
import { bashRefusal } from "./read-only-bash.ts";

const ALLOWED = [
  "git status --short",
  "git diff $FACTORY_BASE -- src/a.ts",
  "git log --oneline -5 | cat",
  "git show HEAD~1:src/a.ts",
  "git blame -L 10,20 src/a.ts",
  "git grep -n scoutPrompt",
  "git ls-files src",
  "git rev-parse HEAD",
  "git branch --list",
  "git worktree list",
  "git --no-pager -C sub log",
  "grep -rn \"=> \" src 2>/dev/null",
  "rg 'rm -rf' src",
  "find src -name '*.ts' | xargs wc -l",
  "cd sub && ls -la",
  "stat src/a.ts",
  "sed -n '1,20p' src/a.ts",
  "bun test src/a.test.ts 2>&1 | tail -5",
  "factory slot -- bun run types > /dev/null",
  "FOO=1 timeout 60 bun test src/a.test.ts",
];

const REFUSED = [
  "echo x > out.txt",
  "git log >> out.txt",
  "bun test &> log.txt",
  "git diff | tee diff.txt",
  "sed -i 's/a/b/' src/a.ts",
  "perl -pi -e 's/a/b/' src/a.ts",
  "rm -rf dist",
  "mv a b",
  "cp a b",
  "mkdir out",
  "touch x",
  "chmod +x run.sh",
  "ln -s a b",
  "git commit -m x",
  "git -C . push",
  "cd x && git reset --hard",
  'bash -c "git stash"',
  "git branch new-branch",
  "git worktree add ../w",
  "git checkout main",
  "npm install left-pad",
  "bun add zod",
  "pip install requests",
  "uv pip install requests",
  "sudo ls",
  "find . -name '*.tmp' -delete",
  "find . -name '*.tmp' -exec rm {} \\;",
  "ls | xargs -n 1 rm",
  "if true; then rm x; fi",
];

test("bash under the read-only guard: reading and checking pass, writing is refused", () => {
  for (const command of ALLOWED) expect({ command, refusal: bashRefusal(command) }).toEqual({ command, refusal: null });
  for (const command of REFUSED) expect({ command, refused: bashRefusal(command) !== null }).toEqual({ command, refused: true });
});
