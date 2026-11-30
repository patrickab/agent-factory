import { afterAll, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const scratch = mkdtempSync(join(tmpdir(), "factory-migrate-wave-logs-"));
process.env.PI_CODING_AGENT_DIR = join(scratch, "agent");
const factoryRoot = join(scratch, "agent", "factory");
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

const { appendWaveEvents, createWave, readWave } = await import("../src/waves.ts");
const { wavePath } = await import("../src/wave-poke.ts");

const OLD_ID = "11111111-1111-4111-8111-111111111111";
const NEW_ID = "22222222-2222-4222-8222-222222222222";
const declarationOf = (id: string, roles: Record<string, string>) => ({
  id, repo: "/repo", tag: "team/w", plan: null, title: "feat: w", request: "r", goal: "g", branch: "main-team-w", target: "main", base: "abc",
  origin: "session-0", createdAt: "2026-01-01T00:00:00.000Z", overrides: { roles },
});
const at = (second: number) => `2026-01-01T00:00:0${second}.000Z`;
const contract = { name: "api", paths: ["run/contract/api"], done: [] };
const oldEvents = [
  { at: at(1), kind: "stage", stage: "advising", reason: null },
  { at: at(2), kind: "advised", summary: "planned" },
  { at: at(3), kind: "note", text: "hi", taskId: null, by: "advisor" },
  { at: at(4), kind: "contract", ...contract, advisor: OLD_ID },
];
const currentEvents = [
  { at: at(1), kind: "stage", stage: "orchestrating", reason: null },
  { at: at(2), kind: "orchestrated", summary: "planned" },
  { at: at(3), kind: "note", text: "hi", taskId: null, by: "orchestrator" },
  { at: at(4), kind: "contract", ...contract, orchestrator: OLD_ID },
] as const;

function writeOldWave(): void {
  const home = join(factoryRoot, "homes", "team", "w", OLD_ID.slice(0, 8));
  mkdirSync(home, { recursive: true });
  const lines = [declarationOf(OLD_ID, { advisor: "strong" }), ...oldEvents].map((line) => JSON.stringify(line));
  writeFileSync(join(home, "wave.jsonl"), `${lines.join("\n")}\n{"at":"torn`);
  mkdirSync(join(factoryRoot, "waves"), { recursive: true });
  symlinkSync(home, join(factoryRoot, "waves", OLD_ID));
}

const migrate = () => execFileSync("bun", [join(import.meta.dir, "migrate-wave-logs.ts"), factoryRoot], { encoding: "utf8" });

test("an old wave log reads like the same wave written today, and a second run changes nothing", async () => {
  writeOldWave();
  await createWave(declarationOf(NEW_ID, { orchestrator: "strong" }));
  await appendWaveEvents(NEW_ID, [...currentEvents]);

  migrate();
  const converted = [readFileSync(wavePath(OLD_ID), "utf8"), readFileSync(wavePath(NEW_ID), "utf8")];
  migrate();
  expect([readFileSync(wavePath(OLD_ID), "utf8"), readFileSync(wavePath(NEW_ID), "utf8")]).toEqual(converted);

  const [old, current] = [await readWave(OLD_ID), await readWave(NEW_ID)];
  expect(old.declaration.overrides).toEqual(current.declaration.overrides);
  expect(old.events).toEqual(current.events);
  expect({ ...old.fold, id: NEW_ID }).toEqual(current.fold);
});
