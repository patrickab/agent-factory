import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { jobsOf, readJob, startJob, stopJob, type JobKind } from "./job.ts";
import { lockRunner, procStart } from "./lock.ts";
import { until } from "../task/core-test-kit.ts";

type TestRecord = { origin: string | null; ended: boolean };

let home: string;
let kind: JobKind<TestRecord>;

const recordPath = (id: string) => join(home, `${id}.json`);
const goPath = (id: string) => join(home, `${id}.go`);
const lockPath = (id: string) => join(home, `${id}.lock`);

/** A runner that holds its job until `<id>.go` appears, then records the end through `runJob`. */
const RUNNER_SCRIPT = `
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runJob } from ${JSON.stringify(join(import.meta.dirname, "job.ts"))};
const [id, home] = process.argv.slice(2);
const recordPath = join(home, id + ".json");
const kind = { name: "test job", files: (job) => ({ lock: join(home, job + ".lock"), log: join(home, job + ".log") }) };
await runJob(kind, id, async () => {
  while (!existsSync(join(home, id + ".go"))) await Bun.sleep(20);
  writeFileSync(recordPath, JSON.stringify({ ...JSON.parse(readFileSync(recordPath, "utf8")), ended: true }));
});
`;

beforeAll(() => {
  home = mkdtempSync(join(tmpdir(), "factory-job-"));
  const runner = join(home, "runner.ts");
  writeFileSync(runner, RUNNER_SCRIPT);
  kind = {
    name: "test job",
    runner,
    files: (id) => ({ lock: lockPath(id), log: join(home, `${id}.log`) }),
    ids: async () => readdirSync(home).filter((name) => name.endsWith(".json")).map((name) => name.slice(0, -".json".length)),
    read: async (id) => JSON.parse(readFileSync(recordPath(id), "utf8")) as TestRecord,
    ended: (record) => record.ended,
    origin: (record) => record.origin,
  };
});

afterAll(() => rmSync(home, { recursive: true, force: true }));

/** Starts job `id` of session `origin` and waits until its runner holds the lock. */
async function start(id: string, origin: string | null, cwd = home): Promise<number> {
  const declare = async () => writeFileSync(recordPath(id), JSON.stringify({ origin, ended: false }));
  const discard = async () => rmSync(recordPath(id), { force: true });
  await startJob(kind, id, { env: process.env, cwd, args: [home], declare, discard });
  for (;;) {
    const pid = await lockRunner(lockPath(id), id);
    if (pid !== null) return pid;
    await Bun.sleep(20);
  }
}

const isAlive = async (pid: number) => (await procStart(pid)) !== null;

describe("detached jobs", () => {
  test("running while its runner holds the lock, ended once the record holds the end", async () => {
    const pid = await start("ends", "session-a");
    expect((await readJob(kind, "ends")).state).toBe("running");
    writeFileSync(goPath("ends"), "");
    await until(async () => !(await isAlive(pid)));
    expect((await readJob(kind, "ends")).state).toBe("ended");
    expect(existsSync(lockPath("ends"))).toBe(false);
  });

  test("a runner killed with its lock left behind reads interrupted", async () => {
    const pid = await start("dies", "session-a");
    process.kill(pid, "SIGKILL");
    await until(async () => !(await isAlive(pid)));
    expect(existsSync(lockPath("dies"))).toBe(true);
    expect((await readJob(kind, "dies")).state).toBe("interrupted");
  });

  test("jobsOf lists only the given session's jobs", async () => {
    await start("mine", "session-b");
    await start("theirs", "session-c");
    expect((await jobsOf(kind, "session-b")).map((job) => job.id)).toEqual(["mine"]);
    await Promise.all([stopJob(kind, "mine"), stopJob(kind, "theirs")]);
  });

  test("stopJob ends a running runner and leaves no process behind", async () => {
    const pid = await start("stopped", null);
    await stopJob(kind, "stopped");
    expect(await isAlive(pid)).toBe(false);
    expect(await lockRunner(lockPath("stopped"), "stopped")).toBeNull();
    expect((await readJob(kind, "stopped")).state).toBe("interrupted");
  });

  test("a runner that does not start leaves no lock and its declaration discarded", async () => {
    await expect(start("unstarted", null, join(home, "no-such-dir"))).rejects.toThrow();
    expect(existsSync(lockPath("unstarted"))).toBe(false);
    expect(existsSync(recordPath("unstarted"))).toBe(false);
  });
});
