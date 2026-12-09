/** The map tools (`map-tools.ts`) registered on a stand-in Pi, against the memory-store library under the case's root. */
import { beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { headCommit, readMap } from "repo-map";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { caseDir, git, makeRepo, useCoreFixture } from "../core-test-kit.ts";
import { readStore, writeStore } from "../store-test-kit.ts";
import { facts } from "../store.ts";
import { registerMapTools, type MapToolContext, type MapToolName } from "./map-tools.ts";

useCoreFixture();

const STORE = "repo";
const storeRoot = () => join(caseDir, "stores");

type Result = { isError?: boolean; content: { text: string }[] };
type Tool = { execute: (id: string, params: unknown, signal?: AbortSignal, onUpdate?: undefined, ctx?: ExtensionContext) => Promise<Result> };

function tools(names: readonly MapToolName[], context: MapToolContext): Map<string, Tool> {
  const registered = new Map<string, Tool>();
  const pi = { registerTool: (tool: Tool & { name: string }) => registered.set(tool.name, tool) };
  registerMapTools(pi as unknown as ExtensionAPI, names, async () => context);
  return registered;
}

beforeEach(() => {
  Object.assign(process.env, { MEMORY_STORE_ROOT: storeRoot() });
});

describe("map tools", () => {
  test("write only the context's paths and read the listing and the facts", async () => {
    const repo = makeRepo();
    const commit = await headCommit(repo);
    writeStore(storeRoot(), STORE, { memories: { "map/a/c": ["kept\n(explored at c0)"] }, docs: {}, dirs: ["map"], descriptions: { "map/a/c": "c" } });
    const registered = tools(["map_read", "map_write", "map_retire"], { store: STORE, cwd: repo, commit, by: "coder", writes: ["map/a/b"] });
    expect([...registered.keys()].sort()).toEqual(["map_read", "map_retire", "map_write"]);
    const call = (name: string, params: unknown) => registered.get(name)!.execute("call", params);

    expect((await call("map_write", { path: "map/a/b", text: "fact", files: ["a.txt"], description: "b" })).isError).toBeUndefined();
    const before = readStore(storeRoot(), STORE);
    expect(before.memories["map/a/b"]).toEqual([`fact\nfiles: a.txt\n(explored at ${commit})`]);
    expect((await call("map_write", { path: "map/a/c", text: "other", files: ["a.txt"] })).isError).toBe(true);
    expect((await call("map_retire", { path: "map/a/c" })).isError).toBe(true);
    expect(readStore(storeRoot(), STORE)).toEqual(before);

    const listing = (await call("map_read", {})).content[0].text;
    expect(listing).toContain("map/a/b");
    expect(listing).toContain("map/a/c");
    expect((await call("map_read", { paths: ["map/a/b"] })).content[0].text).toContain(`[${(await facts(STORE, "map/a/b"))[0].id}]`);
    expect((await call("map_read", { paths: ["map/a/missing"] })).content[0].text).toContain("map/a/missing");
  });

  test("map_write stores the files a fact is about and refuses one not in the tree", async () => {
    const repo = makeRepo();
    mkdirSync(join(repo, "src"));
    writeFileSync(join(repo, "src/a.ts"), "export const a = 1;\n");
    git(repo, "add", "-A");
    git(repo, "commit", "--quiet", "-m", "files");
    const registered = tools(["map_read", "map_write"], { store: STORE, cwd: repo, commit: await headCommit(repo), by: "coder" });
    const call = (name: string, params: unknown) => registered.get(name)!.execute("call", params);

    expect((await call("map_write", { path: "map/a/b", text: "a is one", files: ["src/a.ts"], description: "b" })).isError).toBeUndefined();
    const [fact] = (await readMap(STORE, repo))[0].facts;
    expect(fact.files).toContain("src/a.ts");
    expect(fact.stale).toBe(false);
    expect((await call("map_read", { paths: ["map/a/b"] })).content[0].text).toContain("src/a.ts");

    const before = readStore(storeRoot(), STORE);
    expect((await call("map_write", { path: "map/a/b", text: "gone", files: ["src/missing.ts"] })).isError).toBe(true);
    expect(readStore(storeRoot(), STORE)).toEqual(before);
  });
});
