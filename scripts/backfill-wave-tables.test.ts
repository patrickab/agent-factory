/** The backfill script goes on past a wave it cannot read, reports it, and exits non-zero. */
import { expect } from "bun:test";
import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { useWaveFixture } from "../src/wave/wave-test-kit.ts";
import { wavePath } from "../src/wave/wave-store.ts";

const test = useWaveFixture();

test("a wave whose log cannot be read is reported and the run goes on", async () => {
  // A directory where the log should be: it exists, so the wave is processed, and reading it fails.
  const brokenIds = ["a0000000-0000-4000-8000-000000000001", "a0000000-0000-4000-8000-000000000002"];
  for (const id of brokenIds) {
    mkdirSync(wavePath(id), { recursive: true });
  }
  const run = Bun.spawnSync(["bun", join(import.meta.dir, "backfill-wave-tables.ts")], { env: process.env, stdout: "pipe", stderr: "pipe" });
  const stderr = run.stderr.toString();
  for (const id of brokenIds) expect(stderr).toContain(id);
  expect(run.stdout.toString()).toContain("2 failed");
  expect(run.exitCode).toBe(1);
  // The fixture's cleanup lists waves and would trip over them too.
  for (const id of brokenIds) rmSync(wavePath(id), { recursive: true });
});
