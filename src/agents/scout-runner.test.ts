/** The scout's runner (`scout-runner.ts`): its brief, and a run end to end in a pi-slot. */
import { beforeEach, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync, readlinkSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { caseDir, git, makeRepo, until, useCoreFixture } from "../task/core-test-kit.ts";
import { writeStore } from "../base/store-test-kit.ts";
import { scoutBrief } from "./scout-runner.ts";
import { waitForScout } from "./scouts.ts";
import { lookPiSlots } from "../pool/pi-slots.ts";
import { SCOUT_REPORT_BUDGETS } from "./prompts.ts";
import { scoutDir, scoutSnapshotRef, startScout, SCOUT_LENGTHS, type ScoutDeclaration } from "./scouts.ts";

useCoreFixture();

beforeEach(() => {
  Object.assign(process.env, { MEMORY_STORE_ROOT: join(caseDir, "stores") });
});

function declarationIn(repo: string): ScoutDeclaration {
  const commit = git(repo, "rev-parse", "HEAD");
  writeStore(join(caseDir, "stores"), basename(repo), {
    memories: { "map/area/one": [`CURRENT-FACT at a.txt:1\n(explored at ${commit})`] },
    docs: {},
    dirs: ["map"],
    descriptions: { "map/area/one": "AREA-SUBJECT" },
  });
  return {
    id: "s1",
    caller: { kind: "session", id: "x" },
    repo,
    cwd: repo,
    concern: "CONCERN",
    questions: ["QUESTION"],
    mapStore: basename(repo),
    plan: null,
    writes: ["map/area/one"],
    length: "normal",
    commit,
    agent: { tier: "small", model: "a/m", thinking: null },
    createdAt: "2000-01-01T00:00:00Z",
  } as ScoutDeclaration;
}

test("the module map comes before the listing, concern and questions", async () => {
  const repo = makeRepo();
  const declaration = declarationIn(repo);
  writeFileSync(join(repo, "m.ts"), "// MODULE-MAP\n");
  git(repo, "add", "-A");
  git(repo, "commit", "--quiet", "-m", "module");
  const brief = (await scoutBrief(declaration, repo)).text;
  const order = ["## The module map", "MODULE-MAP", "map/area/one", "CONCERN", "QUESTION"].map((text) => brief.indexOf(text));
  expect(order.every((index) => index >= 0)).toBe(true);
  expect(order).toEqual([...order].sort((x, y) => x - y));
  expect(brief).not.toContain("CURRENT-FACT");
});

test("the brief carries the report budget of the scout's length, after its questions", async () => {
  const repo = makeRepo();
  for (const length of SCOUT_LENGTHS) {
    const brief = (await scoutBrief({ ...declarationIn(repo), length }, repo)).text;
    const otherBudgets = SCOUT_LENGTHS.filter((other) => other !== length).map((other) => SCOUT_REPORT_BUDGETS[other]);
    expect(brief.indexOf(SCOUT_REPORT_BUDGETS[length])).toBeGreaterThan(brief.indexOf("QUESTION"));
    expect(otherBudgets.some((budget) => brief.includes(budget))).toBe(false);
  }
});

test("a scout run end to end through startScout with the host's fake pi", async () => {
  const repo = makeRepo();
  const declaration = { ...declarationIn(repo), id: crypto.randomUUID() };
  writeFileSync(join(repo, "later.txt"), "later\n");
  git(repo, "add", "later.txt");
  git(repo, "commit", "-qm", "later");

  git(repo, "update-ref", scoutSnapshotRef(declaration.id), declaration.commit);
  const dir = await startScout(declaration);
  const { scout } = await waitForScout(dir);

  expect(scout).toMatchObject({ state: "done" });
  expect(scout.usage?.cost).toBeGreaterThan(0);
  expect(existsSync(join(dir, "report.md"))).toBe(true);
  const sessionDir = join(scoutDir(declaration.caller, declaration.id), "session");
  const sessionFile = readdirSync(sessionDir).find((name) => name.endsWith(".jsonl"));
  const slotDir = readlinkSync((JSON.parse(readFileSync(join(sessionDir, sessionFile!), "utf8").split("\n", 1)[0]) as { cwd: string }).cwd);
  const { slots } = await lookPiSlots();
  expect(slots.find(({ slot }) => slot.dir === slotDir)).toBeDefined();
  expect(git(slotDir, "rev-parse", "HEAD")).toBe(declaration.commit);
  await until(() => git(repo, "for-each-ref", "refs/factory/scouts") === "");
  expect(slots.filter(({ owner }) => owner?.kind === "scout")).toEqual([]);
});
