/**
 * Which runs use the t3 engine, on harness-bridge's t3 test rig: `engine: {url, token}` connects the engine for the
 * tool server and transcripts while agents stay on Pi; `agents: true` also hands agents the engine.
 */
import { expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { writeFakePiLauncher } from "../../node_modules/harness-bridge/test/support/fakePi.ts";
import { startT3Server } from "../../node_modules/harness-bridge/test/support/t3Server.ts";
import { caseDir, useCoreFixture } from "../task/core-test-kit.ts";
import { agentEngine, connectEngine } from "./engine.ts";
import { agentConfigPath } from "./settings.ts";

useCoreFixture();

const RIG_TEST_TIMEOUT_MS = 180_000;

test(
  "agents run on the engine only with engine.agents true; the engine connects either way",
  async () => {
    const t3 = await startT3Server({ providerConfig: { "pi-bare": { binaryPath: await writeFakePiLauncher(mkdtempSync(join(caseDir, "fake-pi-"))) } } });
    try {
      writeFileSync(agentConfigPath(), `engine:\n  url: ${t3.url}\n  token: ${t3.token}\n`);
      expect(await connectEngine(() => {})).not.toBeNull();
      expect(await agentEngine(() => {})).toBeNull();

      writeFileSync(agentConfigPath(), `engine:\n  url: ${t3.url}\n  token: ${t3.token}\n  agents: true\n`);
      expect(await agentEngine(() => {})).not.toBeNull();
    } finally {
      await t3.stop();
    }
  },
  RIG_TEST_TIMEOUT_MS,
);
