import { expect, test } from "bun:test";
import { mkdtemp, readFile, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { lastSlotDir, moveSession, rewriteSessionPaths, sessionFolder } from "./session-move.ts";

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

test.each([
  ["a header from before session folders", "/w/slot-1", null, "/w/slot-3", "FOLDER", "FOLDER/src/a.ts"],
  ["a resume in its last slot", "FOLDER", "/w/slot-1", "/w/slot-1", "FOLDER", "/w/slot-1/src/a.ts"],
  ["a resume in another slot", "FOLDER", "/w/slot-1", "/w/slot-3", "FOLDER", "FOLDER/src/a.ts"],
])("moveSession points the folder at the slot and rewrites only stale slot paths: %s", async (_case, headerCwd, lastSlot, slotDir, movedCwd, movedPath) => {
  const dir = await mkdtemp(join(tmpdir(), "session-move-"));
  const session = { dir, id: "s1" };
  const folder = sessionFolder(session);
  if (lastSlot !== null) await symlink(lastSlot, folder);
  const file = join(dir, "x_s1.jsonl");
  const named = (text: string) => text.replaceAll("FOLDER", folder);
  const sessionText = (cwd: string, path: string) => `${JSON.stringify({ type: "session", cwd: named(cwd) })}\n{"p":"${named(path)}","q":"${folder}/b.ts"}\n`;
  await writeFile(file, sessionText(headerCwd, "/w/slot-1/src/a.ts"));
  await moveSession(session, file, slotDir);
  expect(await lastSlotDir(session)).toBe(slotDir);
  expect(await readFile(file, "utf8")).toBe(sessionText(movedCwd, movedPath));
});
