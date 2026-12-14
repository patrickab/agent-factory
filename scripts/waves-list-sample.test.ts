/**
 * The published sample (contract waves-list-answer) as other repositories run it: a process whose stdout is one full
 * `waves.list` answer, every field a renderer reads present, and which leaves the homes it was given untouched.
 */
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AgentTable, FactoryTree, TreeRow } from "../src/answers.ts";

type SampleAnswer = { tree: FactoryTree; agents: AgentTable; brainstorm: object | null };

const allRows = (rows: readonly TreeRow[]): TreeRow[] => rows.flatMap((row) => [row, ...allRows(row.rows)]);

test("the sample prints one complete waves.list answer and leaves the given homes empty", async () => {
  const root = mkdtempSync(join(tmpdir(), "factory-waves-list-sample-test-"));
  const homes = { PI_CODING_AGENT_DIR: join(root, "agent"), MEMORY_STORE_ROOT: join(root, "stores"), HOME: join(root, "home") };
  for (const dir of Object.values(homes)) mkdirSync(dir);
  try {
    const sample = Bun.spawn(["bun", join(import.meta.dir, "waves-list-sample.ts")], { env: { ...process.env, ...homes, BUN_RUNTIME_TRANSPILER_CACHE_PATH: "0" }, stdout: "pipe", stderr: "inherit" });
    const stdout = await new Response(sample.stdout).text();
    expect(await sample.exited).toBe(0);

    const { tree, agents, brainstorm } = JSON.parse(stdout) as SampleAnswer;
    const { window, ...perTaskNumbers } = tree.header.perTask;
    const planRows = allRows([...tree.now, ...tree.plans, ...tree.history]).filter((row) => row.id.includes("plan:"));
    expect([tree.header.cost, ...Object.values(perTaskNumbers)]).not.toContain(null);
    expect(window).toEqual({ kind: "plans", n: 10 });
    expect([agents.rows, agents.foot, agents.totals, planRows].map((list) => list.length)).not.toContain(0);
    expect(brainstorm).not.toBeNull();
    expect(Object.values(homes).flatMap((dir) => readdirSync(dir))).toEqual([]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
