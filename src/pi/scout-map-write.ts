/**
 * The scout's factory tools, loaded by the factory entry (`factory-agent.ts`).
 *
 * - Provides `map_read`, `map_write`, `map_retire`, `module_map_write` (`map-tools.ts`) on the repository's map: the store, the commit and
 *   the scout's directory come from its agent values at each call, the paths it may write from its record (`readScout`)
 * - Provides the read-only `git` tool (`git-tool.ts`) for the history
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { SCOUT_COMMIT_ENV, SCOUT_DIR_ENV, SCOUT_STORE_ENV, readScout } from "../scouts.ts";
import { registerGitTool } from "./git-tool.ts";
import { registerMapTools } from "./map-tools.ts";
import { agentValue } from "./agent-values.ts";

export default function (pi: ExtensionAPI) {
  registerGitTool(pi);
  registerMapTools(pi, ["map_read", "map_write", "map_retire", "module_map_write"], async () => {
    const store = agentValue(SCOUT_STORE_ENV);
    const commit = agentValue(SCOUT_COMMIT_ENV);
    const scoutDir = agentValue(SCOUT_DIR_ENV);
    if (!store || !commit || !scoutDir) throw new Error("the map tools run only in a scout (no store, commit or scout directory in its values)");
    const { declaration } = await readScout(scoutDir);
    return { store, commit, cwd: process.cwd(), by: "scout", scoutDir, writes: declaration.writes };
  });
}
