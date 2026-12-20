/**
 * The plan's owner notes (contract `owner-notes`): `owner-notes.md` in the plan's store, what the owner of the change
 * needs to know, in four sections. A landing appends the owner entries of the waves it covers first (`plan-landing.ts`).
 * - The supervisor edits and deletes lines by hand: existing lines are never rewritten, an entry goes at the end of its
 *   section, a removed section heading is written again before the next present section
 * - Never re-adds a line: each wave's entries are appended by exactly one landing, the caller chooses which waves
 * - The entries come from a wave's last `orchestrated` event (it restates the whole closing)
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { memoryStoreRoot } from "../base/store.ts";
import { ifMissing, writeAtomic } from "../base/util.ts";
import type { OwnerNote, OwnerNoteSection, WaveFile } from "../wave/wave-record.ts";
import { planNameOf } from "../wave/wave-store.ts";

/** The file's section headings in file order. */
const SECTION_HEADINGS: Record<OwnerNoteSection, string> = {
  can_do: "## What you can now do and how",
  differs: "## What works differently than specified",
  limits: "## Limits and risks in use",
  open: "## Open decisions and follow-ups",
};
const SECTIONS = Object.keys(SECTION_HEADINGS) as OwnerNoteSection[];

export const ownerNotesPath = (store: string) => join(memoryStoreRoot(), store, "owner-notes.md");

/** The owner entries of the wave's closing; [] without one or written before entries carried an audience. */
function waveOwnerNotes(wave: WaveFile): OwnerNote[] {
  const closing = wave.events.findLast((event) => event.kind === "orchestrated");
  if (closing?.kind !== "orchestrated") return [];
  return closing.owner_notes ?? [];
}

/** `lines` with `entries` at the end of `section`; a missing heading is written again before the next present section. */
function withSectionEntries(lines: string[], section: OwnerNoteSection, entries: readonly string[]): string[] {
  const isHeading = (line: string) => line.startsWith("#");
  const headingIndex = lines.indexOf(SECTION_HEADINGS[section]);
  if (headingIndex === -1) {
    const laterHeadings = SECTIONS.slice(SECTIONS.indexOf(section) + 1).map((later) => SECTION_HEADINGS[later]);
    const nextIndex = lines.findIndex((line) => laterHeadings.includes(line));
    const at = nextIndex === -1 ? lines.length : nextIndex;
    const separator = at > 0 && lines[at - 1]!.trim() !== "" ? [""] : [];
    return [...lines.slice(0, at), ...separator, SECTION_HEADINGS[section], "", ...entries, "", ...lines.slice(at)];
  }
  const nextHeading = lines.findIndex((line, index) => index > headingIndex && isHeading(line));
  const sectionEnd = nextHeading === -1 ? lines.length : nextHeading;
  const lastContent = lines.slice(headingIndex + 1, sectionEnd).findLastIndex((line) => line.trim() !== "");
  if (lastContent === -1) return [...lines.slice(0, headingIndex + 1), "", ...entries, ...lines.slice(headingIndex + 1)];
  const at = headingIndex + 1 + lastContent + 1;
  return [...lines.slice(0, at), ...entries, ...lines.slice(at)];
}

/**
 * Appends the owner entries of `waves` to the plan's owner notes, creating the file with its four sections when the
 * first entry comes; answers how many it appended.
 */
export async function appendOwnerNotes(store: string, waves: readonly WaveFile[]): Promise<number> {
  const notes = waves.flatMap(waveOwnerNotes);
  if (notes.length === 0) return 0;
  const path = ownerNotesPath(store);
  const created = [`# Owner notes: ${planNameOf(store)}`, "", ...SECTIONS.flatMap((section) => [SECTION_HEADINGS[section], ""])].join("\n");
  const current = await ifMissing(readFile(path, "utf8"), created);
  let lines = current.trimEnd().split("\n");
  for (const section of SECTIONS) {
    const entries = notes.filter((note) => note.section === section).map((note) => `- ${note.text}`);
    if (entries.length > 0) lines = withSectionEntries(lines, section, entries);
  }
  await writeAtomic(path, `${lines.join("\n").trimEnd()}\n`);
  return notes.length;
}
