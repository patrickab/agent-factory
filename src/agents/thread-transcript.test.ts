/**
 * The one reader of a session's entries (`agentSessionEntries`) on harness-bridge's t3 test rig with its fake Pi
 * harness: a thread's transcript in Pi's shapes, merged in time order with its session file's factory entries.
 */
import { expect, test } from "bun:test";
import { appendFileSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { HarnessId, ModelId, TurnUsage } from "harness-bridge";
import { failingTurn, fakePiPrompt, reply, writeFakePiLauncher } from "../../node_modules/harness-bridge/test/support/fakePi.ts";
import { startT3Server } from "../../node_modules/harness-bridge/test/support/t3Server.ts";
import { connectEngine } from "../base/engine.ts";
import { agentConfigPath } from "../base/settings.ts";
import { caseDir, useCoreFixture } from "../task/core-test-kit.ts";
import { recordSessionThread } from "./agent-runs.ts";
import { sessionUsage } from "./metrics.ts";
import { agentSessionEntries } from "./thread-transcript.ts";

useCoreFixture();

const RIG_TEST_TIMEOUT_MS = 180_000;
const NO_AGENT = { systemPrompt: "", tools: [], mcpServers: [], skills: [], contextFiles: [] };

type Entry = Record<string, unknown>;
const messageOf = (entry: Entry) => entry.message as { role: string; stopReason?: string; content: { type: string; text?: string }[] };

test(
  "a thread session's entries: its transcript as Pi messages between its file's factory entries, each turn's usage once, a failed turn ending in an error",
  async () => {
    const t3 = await startT3Server({ providerConfig: { "pi-bare": { binaryPath: await writeFakePiLauncher(mkdtempSync(join(caseDir, "fake-pi-"))) } } });
    try {
      writeFileSync(agentConfigPath(), `engine:\n  url: ${t3.url}\n  token: ${t3.token}\n`);
      const engine = (await connectEngine(() => {}))!;
      const workspace = join(caseDir, "workspace");
      const session = { dir: join(caseDir, "task-session"), id: "task-session-id" };
      mkdirSync(workspace, { recursive: true });
      mkdirSync(session.dir, { recursive: true });
      const thread = (await engine.createSession({ agent: NO_AGENT, harness: "pi-bare" as HarnessId, model: "fake/echo" as ModelId, workspace })).id;
      await recordSessionThread(session, thread);

      const logPath = join(session.dir, `2025-01-01T00-00-00-000Z_${session.id}.jsonl`);
      const factoryEntry = (customType: string) => `${JSON.stringify({ type: "custom", customType, data: {}, timestamp: new Date().toISOString() })}\n`;
      writeFileSync(logPath, `${JSON.stringify({ type: "session", id: session.id, timestamp: new Date().toISOString(), cwd: workspace })}\n`);
      const answered = await engine.awaitTurn(await engine.send(thread, { message: [{ type: "text", text: fakePiPrompt(reply("FIRST ANSWER")) }] }));
      appendFileSync(logPath, factoryEntry("factory-round"));
      await engine.awaitTurn(await engine.send(thread, { message: [{ type: "text", text: fakePiPrompt(failingTurn("provider down")) }] }));

      const entries = await agentSessionEntries(session);
      const shapes = entries.map((entry) => (entry.type === "message" ? `${messageOf(entry).role}:${messageOf(entry).stopReason ?? ""}` : String(entry.customType ?? entry.type)));
      expect(shapes).toEqual(["session", "user:", "assistant:stop", "factory-round", "user:", "assistant:error"]);
      expect(messageOf(entries[2]).content).toEqual([{ type: "text", text: "FIRST ANSWER" }]);
      expect(entries.at(-1)!.message).toMatchObject({ errorMessage: expect.any(String) });

      const turnUsage = (answered as { usage: TurnUsage }).usage;
      expect(turnUsage.outputTokens).toBeGreaterThan(0);
      expect(sessionUsage(entries)).toMatchObject({ input: turnUsage.inputTokens, output: turnUsage.outputTokens, cacheRead: turnUsage.cacheReadTokens });
    } finally {
      await t3.stop();
    }
  },
  RIG_TEST_TIMEOUT_MS,
);
