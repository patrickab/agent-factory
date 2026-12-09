import { expect, test } from "bun:test";
import { createHash, randomUUID } from "node:crypto";
import { appendFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { caseDir, noted, restoreEnv, scratch, until, useCoreFixture } from "./core-test-kit.ts";
import { procStart } from "./lock.ts";
import { hostPaths, startAgent, type Assignment, type HostFile, type HostLease } from "./pi-slot-host.ts";
import { lastSlotDir, sessionFolder } from "./session-move.ts";
import { factoryHome } from "./settings.ts";
import { isBusy } from "./util.ts";

useCoreFixture();

const HOST_TEST_TIMEOUT_MS = 60_000;

function leaseOf(): HostLease {
  const dir = join(caseDir, "slot");
  mkdirSync(dir, { recursive: true });
  // The pool's shape: <factoryHome>/pi-slots/<first 12 hex of sha1(slot id)>/host/lock
  const key = createHash("sha1").update("repo/slot-1").digest("hex").slice(0, 12);
  return { slot: { dir, hostLock: join(factoryHome(), "pi-slots", key, "host", "lock") }, release: async () => {} };
}

function assignmentOf(overrides: Partial<Assignment> = {}): Assignment {
  return {
    role: "coder",
    agent: { tier: "small", model: "prov/model-a", thinking: "low" },
    systemPrompt: "system",
    session: { dir: join(caseDir, "sessions"), id: randomUUID() },
    values: {},
    message: "/factory start {}",
    ...overrides,
  };
}

type RpcCommand = { type: string; provider?: string; modelId?: string; level?: string; message?: string };
const rpcOf = (type: string) => noted<RpcCommand>("rpc").filter((command) => command.type === type);

async function runToEnd(lease: HostLease, assignment: Assignment) {
  const run = await startAgent(lease, assignment);
  const end = await run.idle();
  await run.close();
  return end;
}

function sessionHeader(session: Assignment["session"]): { cwd: string } {
  const name = readdirSync(session.dir).find((file) => file.endsWith(`_${session.id}.jsonl`)) as string;
  return JSON.parse(readFileSync(join(session.dir, name), "utf8").split("\n")[0]);
}

test(
  "runs two assignments one after the other in one pi",
  async () => {
    const lease = leaseOf();
    const first = assignmentOf();
    const second = assignmentOf({
      role: "reviewer",
      agent: { tier: "big", model: "other/model-b", thinking: "high" },
      session: { dir: join(caseDir, "reviews"), id: randomUUID() },
    });
    expect(await runToEnd(lease, first)).toEqual({ kind: "settled", error: null });
    expect(await runToEnd(lease, second)).toEqual({ kind: "settled", error: null });
    expect(noted("pid")).toHaveLength(1);
    for (const assignment of [first, second]) {
      expect(sessionHeader(assignment.session).cwd).toBe(sessionFolder(assignment.session));
      expect(await lastSlotDir(assignment.session)).toBe(lease.slot.dir);
    }
    expect(rpcOf("set_model").map(({ provider, modelId }) => `${provider}/${modelId}`)).toEqual(["prov/model-a", "other/model-b"]);
    expect(rpcOf("set_thinking_level").map((command) => command.level)).toEqual(["low", "high"]);
  },
  HOST_TEST_TIMEOUT_MS,
);

test(
  "moves a session of another folder into its own folder, pointed at the slot",
  async () => {
    const lease = leaseOf();
    const foreign = assignmentOf();
    mkdirSync(foreign.session.dir, { recursive: true });
    const header = { type: "session", version: 3, id: foreign.session.id, timestamp: "t", cwd: "/elsewhere" };
    writeFileSync(join(foreign.session.dir, `2026-01-01T00-00-00-000Z_${foreign.session.id}.jsonl`), `${JSON.stringify(header)}\n`);
    expect(await runToEnd(lease, foreign)).toEqual({ kind: "settled", error: null });
    expect(sessionHeader(foreign.session).cwd).toBe(sessionFolder(foreign.session));
    expect(await lastSlotDir(foreign.session)).toBe(lease.slot.dir);
  },
  HOST_TEST_TIMEOUT_MS,
);

test(
  "frees the host within 2 s of its holder's death",
  async () => {
    const lease = leaseOf();
    const gate = join(caseDir, "gate");
    process.env.FAKE_PI_GATE = gate;
    const script = join(caseDir, "holder.ts");
    writeFileSync(
      script,
      `import { startAgent } from ${JSON.stringify(join(import.meta.dir, "pi-slot-host.ts"))};
await startAgent({ slot: ${JSON.stringify(lease.slot)}, release: async () => {} }, ${JSON.stringify(assignmentOf())});
await new Promise(() => {});
`,
    );
    const holder = Bun.spawn(["bun", script], { env: process.env, stdout: "inherit", stderr: "inherit" });
    await until(() => rpcOf("prompt").length === 1);
    holder.kill("SIGKILL");
    await holder.exited;
    writeFileSync(gate, "");
    const killedAt = Date.now();
    let run = await startAgent(lease, assignmentOf()).catch((error) => error);
    while (isBusy(run) && Date.now() - killedAt < 2_000) run = await startAgent(lease, assignmentOf()).catch((error) => error);
    expect(Date.now() - killedAt).toBeLessThan(2_000);
    expect((await run.idle()).kind).toBe("settled");
    await run.close();
  },
  HOST_TEST_TIMEOUT_MS,
);

test(
  "replaces an idle host whose code stamp changed",
  async () => {
    const lease = leaseOf();
    await runToEnd(lease, assignmentOf());
    const oldHost = JSON.parse(readFileSync(hostPaths(lease.slot.hostLock).hostFile, "utf8")) as HostFile;
    appendFileSync(join(scratch, "bin", "pi"), "\n");
    expect(await runToEnd(lease, assignmentOf())).toEqual({ kind: "settled", error: null });
    expect(new Set(noted("pid")).size).toBe(2);
    await until(async () => (await procStart(oldHost.pid)) === null, 5_000);
  },
  HOST_TEST_TIMEOUT_MS,
);

test(
  "abort cancels a waiting run, a later message runs to settled",
  async () => {
    const lease = leaseOf();
    const gate = join(caseDir, "gate");
    process.env.FAKE_PI_GATE = gate;
    const run = await startAgent(lease, assignmentOf());
    await until(() => rpcOf("prompt").length === 1);
    run.abort();
    expect(await run.idle()).toEqual({ kind: "cancelled", error: null });
    writeFileSync(gate, "");
    run.message("/factory approve");
    expect(await run.idle()).toEqual({ kind: "settled", error: null });
    expect(rpcOf("prompt").map((command) => command.message)).toEqual(["/factory start {}", "/factory approve"]);
    await run.close();
  },
  HOST_TEST_TIMEOUT_MS,
);

test(
  "a message during a run that began after pi answered its command follows the run up",
  async () => {
    process.env.FAKE_PI_LATE_START = "1";
    process.env.FAKE_PI_SCRIPT = JSON.stringify(["answer", "run", "followup", "settle"]);
    const run = await startAgent(leaseOf(), assignmentOf());
    for await (const event of run.events()) if (event.type === "agent_start") break;
    run.message("the contract changed");
    expect(await run.idle()).toEqual({ kind: "settled", error: null });
    expect(noted("coder")).toEqual(["the contract changed"]);
    await run.close();
  },
  HOST_TEST_TIMEOUT_MS,
);

test(
  "kills a pi that does not settle after the abort, the next run gets a fresh pi",
  async () => {
    const lease = leaseOf();
    process.env.FAKE_PI_GATE = join(caseDir, "gate");
    process.env.FAKE_PI_IGNORE_ABORT = "1";
    process.env.FACTORY_PI_SETTLE_MS = "300";
    const run = await startAgent(lease, assignmentOf());
    await until(() => rpcOf("prompt").length === 1);
    run.abort();
    await run.close();
    delete process.env.FAKE_PI_GATE;
    delete process.env.FAKE_PI_IGNORE_ABORT;
    expect(await runToEnd(lease, assignmentOf())).toEqual({ kind: "settled", error: null });
    expect(new Set(noted("pid")).size).toBe(2);
  },
  HOST_TEST_TIMEOUT_MS,
);

type ToolEnd = { type: "tool_execution_end"; toolName: string; result: { details?: { summary?: string; findings?: unknown[] } } };
type AssistantEnd = { type: "message_end"; message: { content?: { text: string }[] } };

const lastToolEnd = (events: unknown[]) => (events as ToolEnd[]).filter((event) => event.type === "tool_execution_end").at(-1);

test(
  "plays each role of its assignment on one warm host",
  async () => {
    const savedEnv = { ...process.env };
    try {
      process.env.FAKE_VERDICT_wave = "reject";
      process.env.FAKE_ORCHESTRATION = "orchestrated";
      process.env.FAKE_PLAN = "[]";
      process.env.FAKE_ARCHITECT = JSON.stringify({ contracts: [], done: {} });
      process.env.FAKE_SCOUT = JSON.stringify({ report: "the scout's report" });
      const lease = leaseOf();
      const roles: { assignment: Partial<Assignment>; ends: (events: unknown[]) => void }[] = [
        { assignment: { role: "reviewer", message: "Review the wave" }, ends: (events) => expect(lastToolEnd(events)?.result.details?.findings).toHaveLength(2) },
        { assignment: { role: "orchestrator" }, ends: (events) => expect(lastToolEnd(events)?.result.details?.summary).toBe("orchestrated") },
        { assignment: { role: "planner" }, ends: (events) => expect(lastToolEnd(events)?.toolName).toBe("plan_done") },
        { assignment: { role: "architect" }, ends: (events) => expect(lastToolEnd(events)?.toolName).toBe("architect_done") },
        {
          assignment: { role: "scout" },
          ends: (events) => expect((events as AssistantEnd[]).filter((event) => event.type === "message_end").at(-1)?.message.content?.[0]?.text).toBe("the scout's report"),
        },
      ];
      for (const { assignment, ends } of roles) {
        const run = await startAgent(lease, assignmentOf(assignment));
        const events: unknown[] = [];
        const collected = (async () => {
          for await (const event of run.events()) events.push(event);
        })();
        expect(await run.idle()).toEqual({ kind: "settled", error: null });
        await run.close();
        await collected;
        ends(events);
        expect((events.at(-1) as { type: string }).type).toBe("agent_settled");
      }
      const coder = assignmentOf();
      expect(await runToEnd(lease, coder)).toEqual({ kind: "settled", error: null });
      const name = readdirSync(coder.session.dir).find((file) => file.endsWith(`_${coder.session.id}.jsonl`)) as string;
      const entries = readFileSync(join(coder.session.dir, name), "utf8").trim().split("\n").map((line) => JSON.parse(line));
      const states = entries.filter((entry) => entry.customType === "factory-state").map((entry) => entry.data.state);
      expect(states).toEqual(["running", "waiting_approve"]);
      expect(noted("pid")).toHaveLength(1);
    } finally {
      restoreEnv(savedEnv);
    }
  },
  HOST_TEST_TIMEOUT_MS,
);
