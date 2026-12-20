import { expect, test } from "bun:test";
import { existsSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { approvedPlanStore, git, makeRepo, until, useCoreFixture } from "../task/core-test-kit.ts";
import { declaration } from "../wave/wave-test-kit.ts";
import { appendWaveEvent, createWave } from "../wave/wave-store.ts";
import { proofsDir, proofView } from "../wave/gates-prove.ts";
import type { WaveDeclaration } from "../answers.ts";
import { appendPlanEvent } from "./plan-state.ts";
import { affectedFiles, SYNC_DIFF_LINES, syncMessage, targetGate } from "./sync-facts.ts";

useCoreFixture();

let waveSerial = 0;

function commitFiles(repo: string, files: Record<string, string>, message: string): string {
  for (const [path, text] of Object.entries(files)) writeFileSync(join(repo, path), text);
  git(repo, "add", "-A");
  git(repo, "commit", "--quiet", "-m", message);
  return git(repo, "rev-parse", "HEAD");
}

/** A wave of `repo` whose merge produced `to`. */
async function mergedWave(repo: string, to: string, overrides: Partial<WaveDeclaration>): Promise<void> {
  const id = `50000000-0000-4000-8000-${String(++waveSerial).padStart(12, "0")}`;
  await createWave(declaration(id, { repo, ...overrides }));
  await appendWaveEvent(id, { at: new Date().toISOString(), kind: "merge", from: "base", to });
}

const proofCount = () => (existsSync(proofsDir()) ? readdirSync(proofsDir()).filter((name) => name.endsWith(".jsonl")).length : 0);

test("affectedFiles: changed files the work touches or imports, empty when unaffected", async () => {
  const repo = makeRepo();
  const commit = commitFiles(
    repo,
    { "lib.ts": "export const lib = 1;\n", "util.ts": "export const util = 1;\n", "app.ts": 'import { lib } from "./lib.ts";\nexport const app = lib;\n', "other.ts": "export const other = 1;\n" },
    "sources",
  );
  const cases: { changed: string[]; touched: string[]; affected: string[] }[] = [
    { changed: ["lib.ts", "other.ts"], touched: ["other.ts"], affected: ["other.ts"] },
    { changed: ["lib.ts"], touched: ["app.ts"], affected: ["lib.ts"] },
    { changed: ["app.ts", "lib.ts"], touched: ["app.ts"], affected: ["app.ts", "lib.ts"] },
    { changed: ["util.ts"], touched: ["app.ts"], affected: [] },
    { changed: ["lib.ts"], touched: [], affected: [] },
  ];
  for (const { changed, touched, affected } of cases) {
    expect([changed, touched, await affectedFiles(repo, commit, changed, touched)]).toEqual([changed, touched, affected]);
  }
});

test("targetGate: a failing commit stays failing without a new proof", async () => {
  const repo = makeRepo();
  const commit = commitFiles(repo, { "factory.yaml": 'merge_gates:\n  - [sh, -c, "exit 1"]\n' }, "red gates");
  const started = await targetGate(repo, "main", commit, null, process.env);
  if (started.state !== "pending") throw new Error(`expected a pending proof, got ${started.state}`);
  await until(async () => (await proofView(started.proof)).state === "failing", 60_000);

  expect(await targetGate(repo, "main", commit, null, process.env)).toEqual({ state: "failing", proof: started.proof, step: "sh -c exit 1" });
  expect(proofCount()).toBe(1);
});

test("targetGate: a plan's landed commit is green without a proof", async () => {
  const repo = makeRepo();
  const commit = commitFiles(repo, { "factory.yaml": 'merge_gates:\n  - [sh, -c, "exit 1"]\n' }, "red gates");
  const { plan } = await approvedPlanStore(repo);
  await appendPlanEvent(plan.plan, { kind: "landed", target: "main", commit });
  await mergedWave(repo, "a-commit-of-the-central-branch", { plan: plan.plan });

  expect(await targetGate(repo, "main", commit, null, process.env)).toEqual({ state: "green" });
  expect(proofCount()).toBe(0);
});

test("syncMessage: conflicts first, the served specification, the diff capped with the rest named", async () => {
  const repo = makeRepo();
  const from = git(repo, "rev-parse", "HEAD");
  const bigText = Array.from({ length: SYNC_DIFF_LINES + 50 }, (_, index) => `line ${index}`).join("\n");
  const to = commitFiles(repo, { "big.txt": `${bigText}\n`, "small.txt": "small\n" }, "feat: the target moves");
  const { plan, specificationIds } = await approvedPlanStore(repo, [{ title: "Sync the target" }]);
  await mergedWave(repo, to, { plan: plan.plan, specifications: specificationIds });

  const message = await syncMessage({ cwd: repo, from, to, files: ["big.txt", "small.txt"], conflicts: ["conflicted.ts"] });

  const addedLines = message.split("\n").filter((line) => line.startsWith("+line") || line === "+small");
  expect(addedLines.length).toBeLessThanOrEqual(SYNC_DIFF_LINES);
  expect(message).toContain(`git diff ${from} ${to} -- big.txt`);
  expect(message).toContain(`git diff ${from} ${to} -- small.txt`);
  expect(message.indexOf("conflicted.ts")).toBeLessThan(message.indexOf("big.txt"));
  expect(message).toContain(`${specificationIds[0]} Sync the target`);
  expect(message).toContain(join("brainstorm", "run", "specification.jsonl"));
  expect(message).toContain("feat: the target moves");
});
