/**
 * Loaded only by a scout's child (`pi -ne -e scout-map-write.ts`, `scout-runner.ts`), never into a coding session.
 *
 * - Provides `map_read`, `map_write`, `map_retire` (`map-tools.ts`) on the repository's map: the store, the commit and
 *   the scout's directory come from its environment, the paths it may write from its `scout.json`
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { SCOUT_COMMIT_ENV, SCOUT_DIR_ENV, SCOUT_STORE_ENV, type ScoutDeclaration } from "../scouts.ts";
import { registerMapTools } from "./map-tools.ts";

export default function (pi: ExtensionAPI) {
  registerMapTools(pi, ["map_read", "map_write", "map_retire"], async () => {
    const store = process.env[SCOUT_STORE_ENV];
    const commit = process.env[SCOUT_COMMIT_ENV];
    const scoutDir = process.env[SCOUT_DIR_ENV];
    if (!store || !commit || !scoutDir) throw new Error("the map tools run only in a scout (no store, commit or scout directory in its environment)");
    const declaration = JSON.parse(await readFile(join(scoutDir, "scout.json"), "utf8")) as ScoutDeclaration;
    return { store, commit, cwd: process.cwd(), scoutDir, writes: declaration.writes };
  });
}
