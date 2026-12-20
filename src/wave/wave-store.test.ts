/** The log, index and file tests of the wave store (`wave-store.ts`), over a temp factory home and store root. */
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { appendWaveEvent, appendWaveEvents, createWave, findWave, listWaves, readWave, RECENT_WAVES_MS, type WaveFilter, waveDir, wavePath } from "./wave-store.ts";
import { declaration, spec, uuid } from "./wave-test-kit.ts";
import { restoreEnv } from "../task/core-test-kit.ts";

const scratch = realpathSync(mkdtempSync(join(tmpdir(), "factory-waves-test-")));
const savedEnv = { ...process.env };
process.env.PI_CODING_AGENT_DIR = join(scratch, "agent");
process.env.MEMORY_STORE_ROOT = join(scratch, "stores");

afterAll(() => {
  restoreEnv(savedEnv);
  rmSync(scratch, { recursive: true, force: true });
});

beforeEach(() => {
  rmSync(join(scratch, "agent"), { recursive: true, force: true });
  rmSync(join(scratch, "stores"), { recursive: true, force: true });
});

const ONE = uuid(1);

describe("wave records", () => {

  test("events append one per line and read back in order; at defaults to now", async () => {
    await createWave(declaration(ONE));
    await appendWaveEvent(ONE, { at: "t1", kind: "tasks", tasks: [spec("a")] });
    const stage = await appendWaveEvent(ONE, { kind: "stage", stage: "reviewing", reason: null });
    expect(stage.at).toMatch(/^\d{4}-\d\d-\d\dT/);
    expect((await readWave(ONE)).events).toEqual([{ at: "t1", kind: "tasks", tasks: [spec("a")] }, stage]);
  });

  test("a torn line is skipped and the next append starts a line of its own", async () => {
    await createWave(declaration(ONE));
    appendFileSync(wavePath(ONE), '{"at":"t1","kind":"sta');
    expect((await readWave(ONE)).events).toEqual([]);
    await appendWaveEvent(ONE, { at: "t2", kind: "stage", stage: "blocked", reason: "infra" });
    expect((await readWave(ONE)).events).toEqual([{ at: "t2", kind: "stage", stage: "blocked", reason: "infra" }]);
  });

  test("listWaves answers by scope, plan and ids whatever the scope, narrowed by repo and tag", async () => {
    const [open, recent, old] = [uuid(11), uuid(12), uuid(13)];
    const plan = "repo-dir/plan-a";
    mkdirSync(join(scratch, "stores", plan, "run"), { recursive: true });
    const longAgo = new Date(Date.now() - 2 * RECENT_WAVES_MS).toISOString();
    await createWave(declaration(open, { repo: "/r1", tag: "x/open", plan, createdAt: "2026-01-01T00:00:01.000Z" }));
    await createWave(declaration(recent, { repo: "/r1", tag: "y/recent", plan: null, createdAt: "2026-01-01T00:00:02.000Z" }));
    await createWave(declaration(old, { repo: "/r2", tag: "x/old", plan, createdAt: "2026-01-01T00:00:03.000Z" }));
    await appendWaveEvent(recent, { kind: "stage", stage: "merged", reason: null });
    await appendWaveEvent(old, { at: longAgo, kind: "stage", stage: "cancelled", reason: null });
    const cases: [WaveFilter, string[]][] = [
      [{ scope: "open" }, [open]],
      [{}, [open, recent]],
      [{ scope: "all" }, [open, recent, old]],
      [{ plan, scope: "open" }, [open, old]],
      [{ ids: [old, uuid(99)], scope: "open" }, [old]],
      [{ repo: "/r1" }, [open, recent]],
      [{ repo: "/r2", scope: "all" }, [old]],
      [{ tag: "x", scope: "all" }, [open, old]],
    ];
    for (const [filter, ids] of cases) expect([filter, (await listWaves(filter)).map((wave) => wave.declaration.id)]).toEqual([filter, ids]);
  });

  test("findWave resolves an id, an id prefix and a tag (the newest not cancelled), and refuses an unknown tag", async () => {
    const [older, newer, cancelled] = ["41", "52", "63"].map((head) => `${head}000000-0000-4000-8000-000000000000`);
    await createWave(declaration(older, { tag: "plan/specification-1", createdAt: "2026-01-01T00:00:01.000Z" }));
    await createWave(declaration(newer, { tag: "plan/specification-1", createdAt: "2026-01-01T00:00:02.000Z" }));
    await createWave(declaration(cancelled, { tag: "plan/specification-1", createdAt: "2026-01-01T00:00:03.000Z" }));
    await appendWaveEvent(cancelled, { kind: "stage", stage: "cancelled", reason: null });
    const cases: [string, string][] = [
      [older, older],
      [cancelled.slice(0, 8), cancelled],
      ["plan/specification-1", newer],
    ];
    for (const [name, id] of cases) expect([name, (await findWave(name)).declaration.id]).toEqual([name, id]);
    await expect(findWave("plan/specification-2")).rejects.toMatchObject({ code: "not_found" });
  });

  test("a wave that ended before the window is listed again once it is written to", async () => {
    const [untouched, rewritten] = [uuid(21), uuid(22)];
    const longAgo = new Date(Date.now() - 2 * RECENT_WAVES_MS).toISOString();
    for (const [index, id] of [untouched, rewritten].entries()) {
      await createWave(declaration(id, { tag: `t/${index}`, createdAt: `2026-01-01T00:00:0${index}.000Z` }));
      await appendWaveEvent(id, { at: longAgo, kind: "stage", stage: "merged", reason: null });
    }
    expect((await listWaves()).map((wave) => wave.declaration.id)).toEqual([]);
    await appendWaveEvent(rewritten, { kind: "note", text: "landed", taskId: null });
    expect((await listWaves()).map((wave) => wave.declaration.id)).toEqual([rewritten]);
  });

  test("waves declared in the same millisecond are listed by id", async () => {
    const ids = [uuid(32), uuid(31), uuid(33)];
    for (const [index, id] of ids.entries()) await createWave(declaration(id, { tag: `t/${index}`, createdAt: "2026-01-01T00:00:00.000Z" }));
    expect((await listWaves({ scope: "all" })).map((wave) => wave.declaration.id)).toEqual([...ids].sort());
  });

  test("concurrent compare-and-appends of two processes each decide from the fold with every earlier append in it", async () => {
    await createWave(declaration(ONE));
    const appendsPerProcess = 10;
    const script = `import { appendWaveEvents } from ${JSON.stringify(join(import.meta.dir, "wave-store.ts"))};
import { spec } from ${JSON.stringify(join(import.meta.dir, "wave-test-kit.ts"))};
for (let i = 0; i < ${appendsPerProcess}; i++) await appendWaveEvents(${JSON.stringify(ONE)}, (fold) => [{ kind: "tasks", tasks: [spec("k" + fold.tasks.length)] }]);`;
    const run = () => promisify(execFile)(process.execPath, ["-e", script], { env: { ...process.env }, encoding: "utf8" });
    await Promise.all([run(), run()]);
    const wave = await readWave(ONE);
    const keysInLogOrder = wave.events.flatMap((event) => (event.kind === "tasks" ? event.tasks.map((task) => task.key) : []));
    const expectedKeys = Array.from({ length: 2 * appendsPerProcess }, (_, index) => `k${index}`);
    expect([keysInLogOrder, wave.fold.tasks.map((task) => task.key)]).toEqual([expectedKeys, expectedKeys]);
  });

  test("a wave read back after its kept fold was removed folds the same state; no fold.json is written", async () => {
    await createWave(declaration(ONE));
    await appendWaveEvents(ONE, [{ kind: "tasks", tasks: [spec("a")] }, { kind: "stage", stage: "reviewing", reason: null }]);
    const before = await readWave(ONE);
    rmSync(join(waveDir(ONE), "wave.fold"));
    expect(await readWave(ONE)).toEqual(before);
    expect(existsSync(join(waveDir(ONE), "fold.json"))).toBe(false);
  });

});
