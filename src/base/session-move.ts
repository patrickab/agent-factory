// A pi session works in its own folder: a symlink beside its session file, pointed at the pi-slot it runs in. Pi keeps
// the session header's cwd unresolved in its system prompt and tools, so a session resumed in another slot keeps its
// prompt, and with it the provider's prompt cache.
// A path matches (also right after a JSON escape like \n) only at a boundary, so /w/slot-1 never matches inside /w/slot-10 or /a/w/slot-1.
import { mkdir, readFile, readlink, rename, rm, symlink } from "node:fs/promises";
import { dirname, join } from "node:path";
import { ifMissing, writeAtomic } from "./util.ts";

type Session = { dir: string; id: string };

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The folder the session works in: its header's cwd. */
export const sessionFolder = (session: Session): string => join(session.dir, `${session.id}.cwd`);

/** The slot folder the session ran in last, null before its first run. */
export const lastSlotDir = (session: Session): Promise<string | null> => ifMissing(readlink(sessionFolder(session)), null);

/** Replaces `fromDir` by `toDir` wherever `fromDir` stands as a whole path prefix. */
export function rewriteSessionPaths(text: string, fromDir: string, toDir: string): string {
  const boundedDir = new RegExp(`(?:(?<![A-Za-z0-9._/-])|(?<=(?<!\\\\)\\\\[nrtbf]))${escapeRegExp(fromDir)}(?![A-Za-z0-9._-])`, "g");
  return text.replace(boundedDir, () => toDir);
}

/**
 * Points the session's folder at `slotDir`. Its file (null before its first run) is rewritten, atomically, only where it
 * names a slot no longer behind the folder: a header from before session folders, a resolved path in a tool's output.
 */
export async function moveSession(session: Session, sessionFile: string | null, slotDir: string): Promise<void> {
  const folder = sessionFolder(session);
  const previousSlotDir = await lastSlotDir(session);
  if (previousSlotDir !== slotDir) await replaceSymlink(folder, slotDir);
  if (sessionFile === null) return;
  const text = await readFile(sessionFile, "utf8");
  const headerCwd = (JSON.parse(text.split("\n", 1)[0]) as { cwd: string }).cwd;
  const staleDirs = [headerCwd === folder ? null : headerCwd, previousSlotDir === slotDir ? null : previousSlotDir];
  let moved = text;
  for (const staleDir of staleDirs) if (staleDir !== null) moved = rewriteSessionPaths(moved, staleDir, folder);
  if (moved !== text) await writeAtomic(sessionFile, moved);
}

async function replaceSymlink(link: string, target: string): Promise<void> {
  const staged = `${link}.${process.pid}`;
  await mkdir(dirname(link), { recursive: true });
  await rm(staged, { force: true });
  await symlink(target, staged);
  await rename(staged, link);
}
