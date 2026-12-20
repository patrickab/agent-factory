/**
 * The scout's factory tools in Pi, loaded by the factory entry (`factory-agent.ts`).
 *
 * - `map_read`, `map_write` and the read-only `git` come from the agent tool table (`agent-tools.ts`), which a scout
 *   thread gets from the tool server: one implementation for both
 * - Pi's own `bash` stays, guarded: a command that writes is refused (`read-only-bash.ts`)
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { registerAgentTools } from "./agent-tools.ts";
import { guardReadOnlyBash } from "./read-only-bash.ts";

export default function (pi: ExtensionAPI) {
  guardReadOnlyBash(pi);
  registerAgentTools(pi, ["git", "map_read", "map_write"]);
}
