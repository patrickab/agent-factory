#!/usr/bin/env bun
/**
 * One-time script: rewrites the header cwd (line 1 of Pi's session file) of every wave's orchestrator sessions
 * (`orchestrator/` and `advisor/`, `*.jsonl`) to `roleCwd("orchestrator", repo)` and of its wave reviewer sessions
 * (`reviews/*_<waveId>.jsonl`) to `roleCwd("reviewer", repo)`. Pi resumes a session only when its header cwd matches the
 * process cwd, and these children now run in the shared role cwd. Every other byte stays; a second run changes
 * nothing. Delete this script once it ran on every store.
 */
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { roleCwd } from "../src/settings.ts";
import { writeAtomic } from "../src/util.ts";
import { waveDir, waveReviewsDir } from "../src/wave-poke.ts";
import { listWaves } from "../src/waves.ts";

async function rewriteHeaderCwd(file: string, cwd: string): Promise<void> {
  const text = await readFile(file, "utf8");
  const headerEnd = text.indexOf("\n");
  const header = headerEnd === -1 ? text : text.slice(0, headerEnd);
  const parsed = JSON.parse(header) as { type?: string; cwd?: string };
  if (parsed.type !== "session") throw new Error(`${file}: line 1 is no session header`);
  if (parsed.cwd === cwd) return;
  const rest = headerEnd === -1 ? "" : text.slice(headerEnd);
  await writeAtomic(file, JSON.stringify({ ...parsed, cwd }) + rest);
}

async function sessionFiles(dir: string, suffix: string): Promise<string[]> {
  if (!existsSync(dir)) return [];
  return (await readdir(dir)).filter((name) => name.endsWith(suffix)).map((name) => join(dir, name));
}

for (const { declaration } of await listWaves()) {
  const { id, repo } = declaration;
  const orchestratorFiles = [
    ...(await sessionFiles(join(waveDir(id), "orchestrator"), ".jsonl")),
    ...(await sessionFiles(join(waveDir(id), "advisor"), ".jsonl")),
  ];
  for (const file of orchestratorFiles) await rewriteHeaderCwd(file, roleCwd("orchestrator", repo));
  for (const file of await sessionFiles(waveReviewsDir(id), `_${id}.jsonl`)) await rewriteHeaderCwd(file, roleCwd("reviewer", repo));
}
