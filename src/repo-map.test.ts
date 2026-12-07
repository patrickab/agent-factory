/** The repository's map (`repo-map.ts`) against the memory-store library under the case's root and a real repository. */
import { beforeEach, describe, expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { caseDir, git, makeRepo, useCoreFixture } from "./core-test-kit.ts";
import { readStore, writeStore } from "./store-test-kit.ts";
import { agentMap, mapFacts, mapFactsOf, mapListing, mapMove, mapPart, workMap, mapRetire, mapWrite, RENDERED_MAP_NOTE, readMap } from "./repo-map.ts";
import { saveSettings } from "./settings.ts";
import { facts } from "./store.ts";

useCoreFixture();

const STORE = "repo";
const storeRoot = () => join(caseDir, "stores");
const stamped = (text: string, commit: string) => `${text}\n(explored at ${commit})`;

beforeEach(() => {
  Object.assign(process.env, { MEMORY_STORE_ROOT: storeRoot() });
});

/** A repository whose first commit has `a.txt` and `b.txt`, then a commit that changes `a.txt`; answers both commits. */
function repoWithChange(): { repo: string; first: string; head: string } {
  const repo = makeRepo();
  writeFileSync(join(repo, "b.txt"), "b\n");
  git(repo, "add", "-A");
  git(repo, "commit", "--quiet", "-m", "b");
  const first = git(repo, "rev-parse", "HEAD");
  writeFileSync(join(repo, "a.txt"), "changed\n");
  git(repo, "commit", "--quiet", "-am", "change a");
  return { repo, first, head: git(repo, "rev-parse", "HEAD") };
}

const mapWith = (memories: Record<string, string[]>, descriptions: Record<string, string> = {}) => writeStore(storeRoot(), STORE, { memories, docs: {}, dirs: ["map"], descriptions });

describe("readMap", () => {
  test("marks a fact stale when a cited file changed, it has no stamp or its commit is unknown", async () => {
    const { repo, first, head } = repoWithChange();
    // Oldest first: the unstamped fact runs to the end of its section, so it is the oldest, printed last.
    const cases = [
      { text: "no stamp, a.txt:1", stale: true, changed: [] },
      { text: stamped("a holds at a.txt:1", first), stale: true, changed: ["a.txt"] },
      { text: stamped("b holds at b.txt:1", first), stale: false, changed: [] },
      { text: stamped("unknown commit, b.txt:1", "0123456789abcdef0123456789abcdef01234567"), stale: true, changed: [] },
      { text: stamped("current, a.txt:1", head), stale: false, changed: [] },
    ];
    mapWith({ "map/area/one": cases.map((entry) => entry.text) }, { "map/area/one": "one" });
    const [file] = await readMap(STORE, repo);
    const byText = new Map(file.facts.map((fact) => [fact.text, fact]));
    for (const entry of cases) {
      expect({ text: entry.text, stale: byText.get(entry.text)?.stale, changed: byText.get(entry.text)?.changed }).toEqual({ text: entry.text, stale: entry.stale, changed: entry.changed });
    }
  });

  test("both renderings mark the stale fact and name every id", async () => {
    const { repo, first } = repoWithChange();
    mapWith({ "map/area/one": [stamped("b at b.txt:1", first), stamped("a at a.txt:1", first)] }, { "map/area/one": "one" });
    const files = await readMap(STORE, repo);
    const listing = mapListing(files);
    expect(listing).toContain("map/area/one");
    expect(listing).toContain("[stale");
    const factLines = mapFacts(files).split("\n").filter((line) => line.startsWith("- ["));
    expect(factLines.find((line) => line.includes("a at a.txt"))).toContain("[stale");
    expect(factLines.find((line) => line.includes("b at b.txt"))).not.toContain("[stale");
    for (const fact of files[0].facts) expect(mapFacts(files)).toContain(`[${fact.id}]`);
  });

  test("the first read moves the plans' maps in, a second moves nothing", async () => {
    const repo = makeRepo();
    writeStore(storeRoot(), "repo/one", { memories: { "map/shared": ["one fact\n(explored at aaa)"], "map/area/topic": ["topic fact\n(explored at bbb)"] }, docs: {}, dirs: ["map", "run"], descriptions: { "map/shared": "Shared", "map/area/topic": "Topic" } });
    writeStore(storeRoot(), "repo/two", { memories: { "map/shared": ["two fact\n(explored at ccc)"] }, docs: {}, dirs: ["map", "run"], descriptions: { "map/shared": "Shared" } });
    await readMap(STORE, repo);
    const afterFirst = readStore(storeRoot(), STORE).memories;
    await readMap(STORE, repo);
    expect(readStore(storeRoot(), STORE).memories).toEqual(afterFirst);
    expect([...afterFirst["map/unsorted/shared"]].sort()).toEqual(["one fact\n(explored at aaa)", "two fact\n(explored at ccc)"]);
    expect(afterFirst["map/area/topic"]).toEqual(["topic fact\n(explored at bbb)"]);
    expect(readStore(storeRoot(), "repo/one").memories).toEqual({});
    expect(readStore(storeRoot(), "repo/two").memories).toEqual({});
  });
});

describe("mapFactsOf", () => {
  test("shows a stale fact with its id and names a missing file and a path that is no map path", async () => {
    const { repo, first } = repoWithChange();
    mapWith({ "map/waves/x": [stamped("a at a.txt:1", first)] }, { "map/waves/x": "x" });
    const [file] = await readMap(STORE, repo);
    const text = await mapFactsOf(STORE, repo, ["map/waves/x", "map/waves/none", "not-a-map-path/a/b/c"]);
    expect(text).toContain(`[${file.facts[0].id}]`);
    expect(text).toContain("a at a.txt:1");
    expect(text).toContain("[stale");
    expect(text).toContain("map/waves/none");
    expect(text).toContain("not-a-map-path/a/b/c");
  });
});

describe("mapWrite", () => {
  test("adds facts to a path and replaces one by its id", async () => {
    const repo = makeRepo();
    await mapWrite({ store: STORE, commit: "c1", path: "map/a/b", text: "first", description: "a b" });
    await mapWrite({ store: STORE, commit: "c1", path: "a/b", text: "second" });
    const [before] = await readMap(STORE, repo);
    const firstId = before.facts.find((fact) => fact.text.startsWith("first"))?.id;
    await mapWrite({ store: STORE, commit: "c2", path: "map/a/b", text: "first again", id: firstId });
    expect([...readStore(storeRoot(), STORE).memories["map/a/b"]].sort()).toEqual(["first again\n(explored at c2)", "second\n(explored at c1)"]);
  });

  test("refuses a path that is not map/<area>/<subject> and a new file without description", async () => {
    makeRepo();
    for (const path of ["map/a", "a/b/c/d", "../run/x"]) {
      await expect(mapWrite({ store: STORE, commit: "c1", path, text: "t", description: "d" })).rejects.toThrow();
    }
    await expect(mapWrite({ store: STORE, commit: "c1", path: "map/a/new", text: "t" })).rejects.toThrow();
    expect(readStore(storeRoot(), STORE).memories).toEqual({});
  });

  test("two concurrent adds to one path leave two facts", async () => {
    makeRepo();
    await Promise.all(["x", "y"].map((text) => mapWrite({ store: STORE, commit: "c1", path: "map/a/b", text, description: "d" })));
    expect(readStore(storeRoot(), STORE).memories["map/a/b"]).toHaveLength(2);
  });
});

describe("mapMove and mapRetire", () => {
  test("a move keeps texts and stamps, a retire by id keeps the others, an empty path throws", async () => {
    const { repo, first } = repoWithChange();
    const staleText = stamped("stale at a.txt:1", first);
    mapWith({ "map/a/b": [staleText, stamped("ok at b.txt:1", first)], "map/a/c": [stamped("c at b.txt:1", first)] }, { "map/a/b": "b", "map/a/c": "c" });
    await mapMove(STORE, "map/a/b", "map/a/c");
    const files = await readMap(STORE, repo);
    expect(files.map((file) => file.path)).toEqual(["map/a/c"]);
    expect(files[0].facts.map((fact) => fact.text).sort()).toEqual([stamped("c at b.txt:1", first), stamped("ok at b.txt:1", first), staleText]);
    expect(files[0].facts.find((fact) => fact.text === staleText)?.stale).toBe(true);
    await mapRetire(STORE, "map/a/c", files[0].facts[0].id);
    const [after] = await readMap(STORE, repo);
    expect(after.facts.map((fact) => fact.text).sort()).toEqual(files[0].facts.slice(1).map((fact) => fact.text).sort());
    await expect(mapRetire(STORE, "map/a/b")).rejects.toThrow();
    await expect(mapMove(STORE, "map/a/b", "map/a/c")).rejects.toThrow();
  });
});

describe("agentMap", () => {
  const UNKNOWN_COMMIT = "0123456789abcdef0123456789abcdef01234567";

  /** Files A, B, C with times out of path order: B only stale, A old current, stale, new current. */
  function seedThreeFiles(repo: string, head: string): void {
    writeStore(storeRoot(), basename(repo), {
      memories: {
        "map/area/a": [stamped("a old", head), stamped("a stale", UNKNOWN_COMMIT), stamped("a new", head)],
        "map/area/b": [stamped("b stale", UNKNOWN_COMMIT)],
        "map/area/c": [stamped("c only", head)],
      },
      docs: {},
      dirs: ["map"],
      descriptions: { "map/area/a": "A", "map/area/b": "B", "map/area/c": "C" },
      updated: { "map/area/a": "2024-03-01T00:00:00Z", "map/area/b": "2024-01-01T00:00:00Z", "map/area/c": "2024-02-01T00:00:00Z" },
    });
  }

  test("renders current facts oldest first, files by their last change, stale facts and stale-only files left out", async () => {
    const { repo, head } = repoWithChange();
    seedThreeFiles(repo, head);
    const { files, rendered } = await agentMap(repo);
    expect(files.map((file) => file.path).sort()).toEqual(["map/area/a", "map/area/b", "map/area/c"]);
    expect(rendered).toBe(
      [
        RENDERED_MAP_NOTE,
        `### map/area/c — C\n- [f0] ${stamped("c only", head)}`,
        `### map/area/a — A\n- [f2] ${stamped("a old", head)}\n- [f0] ${stamped("a new", head)}`,
      ].join("\n\n"),
    );
  });

  test("renders only up to the repository's maxMapChars", async () => {
    const { repo, head } = repoWithChange();
    seedThreeFiles(repo, head);
    const whole = await agentMap(repo);
    const length = (whole.rendered as string).length;
    await saveSettings(repo, { maxMapChars: length - 1 });
    const below = await agentMap(repo);
    await saveSettings(repo, { maxMapChars: length });
    const exact = await agentMap(repo);
    expect(below.rendered).toBeNull();
    expect(exact.rendered).toBe(whole.rendered);
    expect(below.files).toEqual(exact.files);
  });

  test("a write moves its file's section last, the new fact last", async () => {
    const { repo, head } = repoWithChange();
    seedThreeFiles(repo, head);
    const before = (await agentMap(repo)).rendered as string;
    await mapWrite({ store: basename(repo), commit: head, path: "map/area/c", text: "c newer" });
    const after = (await agentMap(repo)).rendered as string;
    const [, sectionC, sectionA] = before.split("\n\n");
    const [newFact] = await facts(basename(repo), "map/area/c");
    expect(after).toBe([RENDERED_MAP_NOTE, sectionA, `${sectionC}\n- [${newFact.id}] ${stamped("c newer", head)}`].join("\n\n"));
  });
});

describe("mapPart", () => {
  test("is the rendered map within the limit; over it the named files whole, a missing one named, the others listed", async () => {
    const { repo, first, head } = repoWithChange();
    mapWith(
      { "map/area/one": [stamped("CURRENT-ONE b.txt:1", head), stamped("STALE-ONE a.txt:1", first)], "map/area/two": [stamped("FACT-TWO b.txt:1", head)] },
      { "map/area/one": "one", "map/area/two": "two" },
    );
    const named = ["map/area/one", "map/area/missing"];

    const within = await mapPart(repo, named);
    expect(within.startsWith(RENDERED_MAP_NOTE)).toBe(true);
    expect(within).toContain("CURRENT-ONE");
    expect(within).not.toContain("STALE-ONE");

    await saveSettings(repo, { maxMapChars: 1 });
    const over = await mapPart(repo, named);
    const [one] = await readMap(STORE, repo, ["map/area/one"]);
    for (const fact of one.facts) expect(over).toContain(`[${fact.id}]`);
    expect(over).toContain("CURRENT-ONE");
    expect(over).toContain("[stale: changed a.txt] ");
    expect(over).toContain("### map/area/missing (missing from the map)");
    expect(over).toContain("- map/area/two — two · 1 facts");
    expect(over).not.toContain("FACT-TWO");
  });
});

describe("workMap", () => {
  test("lists every file and renders the named ones whole, a missing one named; nothing named renders nothing", async () => {
    const { repo, first, head } = repoWithChange();
    mapWith(
      { "map/area/one": [stamped("CURRENT-ONE b.txt:1", head), stamped("STALE-ONE a.txt:1", first)], "map/area/two": [stamped("FACT-TWO b.txt:1", head)] },
      { "map/area/one": "one", "map/area/two": "two" },
    );

    const withNamed = await workMap(repo, ["map/area/one", "map/x/missing"]);
    expect(withNamed.listing).toContain("- map/area/one — one · 2 facts [stale: 1 of 2]");
    expect(withNamed.listing).toContain("- map/area/two — two · 1 facts");
    const [one] = await readMap(STORE, repo, ["map/area/one"]);
    for (const fact of one.facts) expect(withNamed.named).toContain(`[${fact.id}]`);
    expect(withNamed.named).toContain("[stale: changed a.txt] STALE-ONE");
    expect(withNamed.named).toContain("### map/x/missing (missing from the map)");
    expect(withNamed.named).not.toContain("FACT-TWO");

    const withoutNamed = await workMap(repo, []);
    expect(withoutNamed).toEqual({ listing: withNamed.listing, named: "" });
  });
});
