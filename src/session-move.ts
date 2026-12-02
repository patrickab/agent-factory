// Moves a pi session to another folder: rewrites the header cwd and every path in the file.
// A path matches (also right after a JSON escape like \n) only at a boundary, so /w/slot-1 never matches inside /w/slot-10 or /a/w/slot-1.
import { readFile } from "node:fs/promises";
import { writeAtomic } from "./util.ts";

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Replaces `fromDir` by `toDir` wherever `fromDir` stands as a whole path prefix. */
export function rewriteSessionPaths(text: string, fromDir: string, toDir: string): string {
  const boundedDir = new RegExp(`(?:(?<![A-Za-z0-9._/-])|(?<=(?<!\\\\)\\\\[nrtbf]))${escapeRegExp(fromDir)}(?![A-Za-z0-9._-])`, "g");
  return text.replace(boundedDir, () => toDir);
}

/** Rewrites the session file to `toDir`, atomically; a file whose header cwd is `toDir` stays untouched. */
export async function moveSession(sessionFile: string, toDir: string): Promise<void> {
  const text = await readFile(sessionFile, "utf8");
  const fromDir = (JSON.parse(text.split("\n", 1)[0]) as { cwd: string }).cwd;
  if (fromDir === toDir) return;
  await writeAtomic(sessionFile, rewriteSessionPaths(text, fromDir, toDir));
}
