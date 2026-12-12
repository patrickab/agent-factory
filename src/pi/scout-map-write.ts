/**
 * The scout's factory tools, loaded by the factory entry (`factory-agent.ts`).
 *
 * - Provides `map_read`, `map_write` (`map-tools.ts`) on the repository's map: the store, the commit and the scout's
 *   directory come from its agent values at each call, the directories whose overview it may write (its notes are free) and its plan from its record (`readScout`)
 * - Provides the read-only `git` tool (`git-tool.ts`) for the history
 * - `bash` refuses a command that writes (`read-only-bash.ts`)
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { SCOUT_COMMIT_ENV, SCOUT_DIR_ENV, SCOUT_MAP_STORE_ENV, readScout } from "../agents/scouts.ts";
import { registerGitTool } from "./git-tool.ts";
import { registerMapTools } from "./map-tools.ts";
import { guardReadOnlyBash } from "./read-only-bash.ts";
import { agentValue } from "./agent-values.ts";

export default function (pi: ExtensionAPI) {
  guardReadOnlyBash(pi);
  registerGitTool(pi);
  registerMapTools(pi, ["map_read", "map_write"], async (ctx) => {
    const mapStore = agentValue(SCOUT_MAP_STORE_ENV);
    const commit = agentValue(SCOUT_COMMIT_ENV);
    const scoutDir = agentValue(SCOUT_DIR_ENV);
    if (!mapStore || !commit || !scoutDir) throw new Error("the map tools run only in a scout (no map store, commit or scout directory in its values)");
    const { declaration } = await readScout(scoutDir);
    const author = { role: "scout", id: declaration.id };
    const agent = { role: "scout" as const, author, plan: declaration.plan, session: ctx.sessionManager.getSessionId() };
    return { ...agent, store: mapStore, commit, cwd: process.cwd(), scoutDir, writes: declaration.writes };
  });
}
