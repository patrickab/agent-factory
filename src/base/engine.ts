/**
 * The t3 engine of this process, through `harness-bridge/t3` only: no t3 type reaches the factory.
 * - Url and token: the `engine` key of the user-level agent configuration (`agentConfig`, `<factoryHome>/agents.yaml`);
 *   the factory never starts or stops the engine
 * - Connected once per process and reused; unconfigured or unreachable answers null, logged once per process, and
 *   agents run on Pi in pi-slot hosts
 * - Unconfigured is not kept: the configuration is read again on the next call, so an engine configured later (a test's
 *   own factory home) is connected then
 */
import type { Engine } from "harness-bridge";
import { connectT3 } from "harness-bridge/t3";
import { agentConfig, agentConfigPath, type EngineConfig } from "./settings.ts";
import { errorText } from "./util.ts";

const PI_FALLBACK = "agents run on Pi in pi-slot hosts";

let connection: Promise<Engine | null> | undefined;
let isUnconfiguredLogged = false;

/** The engine of this process; null when it is not configured or cannot be reached. */
export function connectEngine(log: (line: string) => void): Promise<Engine | null> {
  if (connection !== undefined) return connection;
  const config = agentConfig().engine;
  if (config === undefined) {
    if (!isUnconfiguredLogged) log(`no t3 engine configured (key engine in ${agentConfigPath()}): ${PI_FALLBACK}`);
    isUnconfiguredLogged = true;
    return Promise.resolve(null);
  }
  connection = connect(config, log);
  return connection;
}

async function connect(config: EngineConfig, log: (line: string) => void): Promise<Engine | null> {
  try {
    return await connectT3(config);
  } catch (error) {
    log(`the t3 engine at ${config.url} cannot be reached (${errorText(error)}): ${PI_FALLBACK}`);
    return null;
  }
}
