import { expect, test } from "bun:test";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { moveSession, rewriteSessionPaths } from "./session-move.ts";

test.each([
  ['"/w/slot-1"', '"/w/slot-3"'],
  ["/w/slot-1/src/a.ts", "/w/slot-3/src/a.ts"],
  ["/w/slot-1", "/w/slot-3"],
  ["see /w/slot-1", "see /w/slot-3"],
  ["/w/slot-10/x", "/w/slot-10/x"],
  ["<cwd>\\n/w/slot-1\\n</cwd>", "<cwd>\\n/w/slot-3\\n</cwd>"],
  ["<cwd>\\n/w/slot-10\\n</cwd>", "<cwd>\\n/w/slot-10\\n</cwd>"],
  ["/a/w/slot-1/b", "/a/w/slot-1/b"],
])("rewrites %s", (text, expected) => {
  expect(rewriteSessionPaths(text, "/w/slot-1", "/w/slot-3")).toBe(expected);
});

test("moveSession rewrites a file and leaves one already at the target", async () => {
  const dir = await mkdtemp(join(tmpdir(), "session-move-"));
  const moved = join(dir, "a.jsonl");
  const same = join(dir, "b.jsonl");
  const header = (cwd: string) => JSON.stringify({ type: "session", cwd });
  await writeFile(moved, `${header("/w/slot-1")}\n{"p":"/w/slot-1/src/a.ts"}\n`);
  const sameText = `${header("/w/slot-3")}\n{"p":"/w/slot-3/x"}\n`;
  await writeFile(same, sameText);
  await moveSession(moved, "/w/slot-3");
  await moveSession(same, "/w/slot-3");
  expect(await readFile(moved, "utf8")).toBe(`${header("/w/slot-3")}\n{"p":"/w/slot-3/src/a.ts"}\n`);
  expect(await readFile(same, "utf8")).toBe(sameText);
});
