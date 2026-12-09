/**
 * One-time conversion for the removal of the factory's legacy readers; idempotent, prints what it changed.
 * - A wave's `advisor/` home becomes `orchestrator/`, its session `<ts>_advisor.jsonl` `<ts>_orchestrator.jsonl` with header id `orchestrator`
 * - A stored repo setting `roles.advisor` becomes `roles.orchestrator`
 * - A wave log's `contract` event without `changes` gets them from its `paths`; an `orchestrated` event without `goal` gets the declared goal
 */
import { existsSync, readdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { factoryHome } from "../src/settings.ts";

const UNRECORDED_CHANGE = "not recorded: the change was logged before contract changes kept their text";

function migrateAdvisorHome(waveDirectory: string): void {
  const advisorDir = join(waveDirectory, "advisor");
  const orchestratorDir = join(waveDirectory, "orchestrator");
  if (!existsSync(advisorDir) || existsSync(orchestratorDir)) return;
  renameSync(advisorDir, orchestratorDir);
  for (const name of readdirSync(orchestratorDir).filter((file) => file.endsWith("_advisor.jsonl"))) {
    const [header, ...rest] = readFileSync(join(orchestratorDir, name), "utf8").split("\n");
    const renamedHeader = JSON.stringify({ ...JSON.parse(header), id: "orchestrator" });
    writeFileSync(join(orchestratorDir, name.replace(/_advisor\.jsonl$/, "_orchestrator.jsonl")), [renamedHeader, ...rest].join("\n"));
    unlinkSync(join(orchestratorDir, name));
  }
  console.log(`${advisorDir} -> ${orchestratorDir}`);
}

function migrateWaveLog(logPath: string): void {
  const lines = readFileSync(logPath, "utf8").split("\n");
  const declaredGoal: string | undefined = JSON.parse(lines[0]).data.goal;
  let changedEvents = 0;
  const migrated = lines.map((line) => {
    if (line === "") return line;
    const entry = JSON.parse(line);
    const event = entry.data;
    if (event?.kind === "contract" && event.changes === undefined) {
      event.changes = event.paths.map((path: string) => ({ path, new: UNRECORDED_CHANGE }));
    } else if (event?.kind === "orchestrated" && event.goal === undefined) {
      if (declaredGoal === undefined) throw new Error(`${logPath}: an orchestrated event, but the wave declares no goal`);
      event.goal = declaredGoal;
    } else return line;
    changedEvents++;
    return JSON.stringify(entry);
  });
  if (changedEvents === 0) return;
  writeFileSync(logPath, migrated.join("\n"));
  console.log(`${logPath}: ${changedEvents} events completed`);
}

function migrateRepoSettings(settingsPath: string): void {
  const settings = Bun.YAML.parse(readFileSync(settingsPath, "utf8")) as { roles?: Record<string, unknown> } | null;
  const roles = settings?.roles;
  if (roles === undefined || !("advisor" in roles)) return;
  const { advisor, ...current } = roles;
  settings!.roles = "orchestrator" in current ? current : { ...current, orchestrator: advisor };
  writeFileSync(settingsPath, Bun.YAML.stringify(settings, null, 2));
  console.log(`${settingsPath}: roles.advisor -> roles.orchestrator`);
}

const wavesDir = join(factoryHome(), "waves");
for (const id of existsSync(wavesDir) ? readdirSync(wavesDir) : []) {
  migrateAdvisorHome(join(wavesDir, id));
  if (existsSync(join(wavesDir, id, "wave.jsonl"))) migrateWaveLog(join(wavesDir, id, "wave.jsonl"));
}
const reposDir = join(factoryHome(), "repos");
for (const name of existsSync(reposDir) ? readdirSync(reposDir).filter((file) => file.endsWith(".yaml")) : []) migrateRepoSettings(join(reposDir, name));
