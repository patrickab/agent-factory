/** The plan's owner notes (`owner-notes.ts`) over two landings, each covering its waves first (`newlyCoveredWaves`). */
import { expect } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { callAction } from "../core.ts";
import { approvedPlanStore, caseDir, caseTests, makeRepo, useCoreFixture } from "../task/core-test-kit.ts";
import { appendWaveEvent, createWave, listWaves } from "../wave/wave-store.ts";
import { appendOwnerNotes, ownerNotesPath } from "./owner-notes.ts";
import { newlyCoveredWaves } from "./plan-landing.ts";
import { appendPlanEvent, readPlanState } from "./plan-state.ts";

useCoreFixture();

const test = caseTests();

test("two landings append each wave's owner entries once under their sections and keep the supervisor's edits", async () => {
  mkdirSync(join(caseDir, "stores"));
  Object.assign(process.env, { MEMORY_STORE_ROOT: join(caseDir, "stores") });
  const repo = makeRepo();
  await callAction("repos.add", {}, { cwd: repo });
  const { plan: store } = (await approvedPlanStore(repo)).plan;
  const closedWave = async (tag: string, createdAt: string, ownerNotes: { section: string; text: string }[]) => {
    const id = crypto.randomUUID();
    await createWave({ id, repo, tag, plan: store, title: "feat: w", request: "r", branch: `main-${tag.replace("/", "-")}`, target: "main", base: "abc", origin: null, createdAt, overrides: {} });
    const texts = ownerNotes.map((note) => note.text);
    const closing = { kind: "orchestrated", summary: "s", goal: "g", deviations: ["INTERNAL-DEVIATION", ...texts], owner_notes: ownerNotes };
    await appendWaveEvent(id, closing as Parameters<typeof appendWaveEvent>[1]);
    await appendWaveEvent(id, { kind: "stage", stage: "merged", reason: null });
  };
  const land = async () => {
    const before = (await readPlanState(store))!;
    await appendOwnerNotes(store, newlyCoveredWaves(before, await listWaves({ plan: store })));
    await appendPlanEvent(store, { kind: "landed", target: "main", commit: "abc" });
  };

  await closedWave("plan/w1", "2026-01-01T00:00:00.000Z", [
    { section: "open", text: "W1-OPEN" },
    { section: "can_do", text: "W1-CAN" },
    { section: "can_do", text: "W1-DELETED" },
  ]);
  await land();
  const path = ownerNotesPath(store);
  const edited = readFileSync(path, "utf8").replace("- W1-DELETED\n", "").replace("W1-CAN", "W1-CAN, rewritten").replace("## Limits and risks in use\n\n", "");
  writeFileSync(path, edited);
  await closedWave("plan/w2", "2999-01-01T00:00:00.000Z", [
    { section: "can_do", text: "W2-CAN" },
    { section: "limits", text: "W2-LIMIT" },
  ]);
  await land();

  expect(readFileSync(path, "utf8")).toBe(
    [
      `# Owner notes: ${store.split("/").at(-1)}`,
      "",
      "## What you can now do and how",
      "",
      "- W1-CAN, rewritten",
      "- W2-CAN",
      "",
      "## What works differently than specified",
      "",
      "## Limits and risks in use",
      "",
      "- W2-LIMIT",
      "",
      "## Open decisions and follow-ups",
      "",
      "- W1-OPEN",
      "",
    ].join("\n"),
  );
});
