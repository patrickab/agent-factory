/**
 * The wave's part in its plan (`wave-plan.ts`), run by `runWave` over real git repos with the fake `pi` of
 * `wave-test-kit.ts`.
 */
import { describe, expect } from "bun:test";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { runWave } from "./wave-runner.ts";
import { getWave, useWaveFixture, WAVE, waveRepo } from "./wave-test-kit.ts";
import { memoryStoreRoot } from "./store.ts";

const test = useWaveFixture();

describe("the wave runner", () => {

  test("a runner of a plan's wave leaves the plan's report holding the wave at its stage", async () => {
    const store = `report-${crypto.randomUUID()}`;
    mkdirSync(join(memoryStoreRoot(), store), { recursive: true });
    await waveRepo(undefined, "cancelled", {}, store);
    await runWave(WAVE());
    const report = readFileSync(join(memoryStoreRoot(), store, "run", "report.md"), "utf8");
    expect(report).toContain((await getWave()).tag);
    expect(report).toContain(`: cancelled`);
  });

});
