/** The scout's runner (`scout-runner.ts`): its brief, a run end to end in a pi-slot, and the report's MEMORY section. */
import { beforeEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync, readFileSync, readlinkSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { caseDir, git, makeRepo, until, useCoreFixture } from "../task/core-test-kit.ts";
import { writeStore } from "../base/store-test-kit.ts";
import { waitForScout } from "./scouts.ts";
import { lookPiSlots } from "../pool/pi-slots.ts";
import { scoutDir, scoutSnapshotRef, startScout, type ScoutDeclaration } from "./scouts.ts";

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

test("a done scout's report ends with a MEMORY section of its written log, and has none when it wrote nothing", async () => {
  const cases: { writes: { directory: string; summary: string; description: string }[]; memory: string | null }[] = [
    {
      writes: [
        { directory: "", summary: "ROOT-OVERVIEW", description: "ROOT-OVERVIEW" },
        { directory: "sub", summary: "SUB-OVERVIEW", description: "SUB-OVERVIEW" },
      ],
      memory: "MEMORY\n- (the root)\n- sub",
    },
    { writes: [], memory: null },
  ];
  for (const [index, { writes, memory }] of cases.entries()) {
    const repo = makeRepo(true, `memory-${index}`);
    mkdirSync(join(repo, "sub"));
    writeFileSync(join(repo, "sub", "b.txt"), "b\n");
    git(repo, "add", "sub");
    git(repo, "commit", "-qm", "sub");
    const declaration = { ...declarationIn(repo), id: crypto.randomUUID(), writes: ["", "sub"], commit: git(repo, "rev-parse", "HEAD") };
    process.env.FAKE_SCOUT = JSON.stringify({ writes, report: "RESULT\nthe answer" });
    git(repo, "update-ref", scoutSnapshotRef(declaration.id), declaration.commit);
    const dir = await startScout(declaration);
    expect((await waitForScout(dir)).scout).toMatchObject({ state: "done" });

    const report = readFileSync(join(dir, "report.md"), "utf8");
    if (memory === null) expect(report).not.toContain("MEMORY");
    else expect(report.trimEnd().endsWith(memory)).toBe(true);
  }
  delete process.env.FAKE_SCOUT;
});
