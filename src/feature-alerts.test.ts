import { beforeEach, expect, test } from "bun:test";
import { chmodSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { callAction } from "./core.ts";
import { caseDir, fakeRecord, RUN, scratch, TASK_ENTRY, useCoreFixture, writeSession } from "./core-test-kit.ts";
import { notifiedPath } from "./notified.ts";
import { writeTask, type TaskRecord } from "./tasks.ts";

useCoreFixture();

const MINUTE_MS = 60_000;

beforeEach(() => {
  // The recorder in place of notify-send, as the kit's fake `pi`: one line per call.
  writeFileSync(join(scratch, "bin", "notify-send"), `#!/bin/sh\necho call >> "$FAKE_NOTIFY_LOG"\n`);
  chmodSync(join(scratch, "bin", "notify-send"), 0o755);
  Object.assign(process.env, { DISPLAY: ":0", FAKE_NOTIFY_LOG: join(caseDir, "notify.log") });
});

const notifications = () => (existsSync(process.env.FAKE_NOTIFY_LOG as string) ? readFileSync(process.env.FAKE_NOTIFY_LOG as string, "utf8").split("\n").filter(Boolean).length : 0);

function setState(record: TaskRecord, state: string): void {
  writeSession(record, [TASK_ENTRY, { type: "custom", customType: "factory-state", timestamp: "2026-01-01T00:00:00.000Z", data: { state, round: 1, reason: "question" } }]);
}

/** Moves every recorded sending `minutes` into the past: the time passes for the check. */
function age(minutes: number): void {
  const lines = readFileSync(notifiedPath(), "utf8").split("\n").filter(Boolean);
  const aged = lines.map((line) => {
    const entry = JSON.parse(line) as { key: string; at: string };
    return JSON.stringify({ ...entry, at: new Date(Date.parse(entry.at) - minutes * MINUTE_MS).toISOString() });
  });
  writeFileSync(notifiedPath(), `${aged.join("\n")}\n`);
  // The state cache holds each item's `at`: without deleting it reads keep the old times.
  rmSync(notifiedPath().replace(/\.jsonl$/, ".state.json"), { force: true });
}

async function askingTask(): Promise<TaskRecord> {
  const record: TaskRecord = { ...fakeRecord(`abc70000-${RUN}-4000-8000-000000000001`, "/r"), origin: "session-gone" };
  await writeTask(record);
  setState(record, "waiting_answer");
  return record;
}

const check = () => callAction("alerts.check", {});

test("an open question alerts once after 20 minutes and once more after 60, with no notifier running", async () => {
  await askingTask();
  const counts: number[] = [];
  for (const minutes of [0, 25, 0, 40, 0, 120]) {
    if (minutes > 0) age(minutes);
    await check();
    counts.push(notifications());
  }
  expect(counts).toEqual([0, 1, 1, 2, 2, 2]);
});

test("an answered question alerts never", async () => {
  const record = await askingTask();
  await check();
  setState(record, "running");
  age(90);
  await check();
  expect(notifications()).toBe(0);
});

test("an alert whose send failed is sent by the next check", async () => {
  await askingTask();
  await check();
  age(25);
  const failOnce = `#!/bin/sh\nif [ -e "$FAKE_NOTIFY_LOG.failed" ]; then echo call >> "$FAKE_NOTIFY_LOG"; else touch "$FAKE_NOTIFY_LOG.failed"; exit 1; fi\n`;
  writeFileSync(join(scratch, "bin", "notify-send"), failOnce);
  await expect(check()).rejects.toThrow();
  expect(notifications()).toBe(0);
  await check();
  expect(notifications()).toBe(1);
});
