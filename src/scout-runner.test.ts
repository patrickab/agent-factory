/** The scout's brief (`scout-runner.ts`): the module map file, the map's listing, then concern and questions. */
import { beforeEach, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { caseDir, git, makeRepo, useCoreFixture } from "./core-test-kit.ts";
import { writeFakeMemoryStore, writeStore } from "./fake-memory-store.ts";
import { scoutBrief } from "./scout-runner.ts";
import type { ScoutDeclaration } from "./scouts.ts";

useCoreFixture();

beforeEach(() => {
  writeFakeMemoryStore(join(caseDir, "bin"));
  Object.assign(process.env, { PATH: `${join(caseDir, "bin")}:${process.env.PATH}`, FAKE_STORE_ROOT: join(caseDir, "stores") });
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
    store: basename(repo),
    plan: null,
    writes: ["map/area/one"],
    commit,
    agent: { tier: "small", model: "m", thinking: null },
    createdAt: "2000-01-01T00:00:00Z",
  } as ScoutDeclaration;
}

test("the module map file comes before the listing, concern and questions; without it the section is absent", async () => {
  const repo = makeRepo();
  const declaration = declarationIn(repo);
  const without = await scoutBrief(declaration);
  expect(without).not.toContain("## The module map");
  expect(without).toContain("map/area/one");

  mkdirSync(join(repo, ".docs"), { recursive: true });
  writeFileSync(join(repo, ".docs", "module-map.md"), "MODULE-MAP\n");
  const brief = await scoutBrief(declaration);
  const order = ["## The module map", "MODULE-MAP", "map/area/one", "CONCERN", "QUESTION"].map((text) => brief.indexOf(text));
  expect(order.every((index) => index >= 0)).toBe(true);
  expect(order).toEqual([...order].sort((x, y) => x - y));
  expect(brief).not.toContain("CURRENT-FACT");
});
