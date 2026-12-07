/** The map tools (`map-tools.ts`) registered on a stand-in Pi, against the memory-store library under the case's root. */
import { beforeEach, describe, expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { readModuleMap } from "repo-map";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { caseDir, git, makeRepo, useCoreFixture } from "../core-test-kit.ts";
import { readStore, writeStore } from "../store-test-kit.ts";
import { facts } from "../store.ts";
import { mapToolContext, registerMapTools, type MapToolContext, type MapToolName } from "./map-tools.ts";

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
    writeStore(storeRoot(), STORE, { memories: { "map/a/c": ["kept\n(explored at c0)"] }, docs: {}, dirs: ["map"], descriptions: { "map/a/c": "c" } });
    const registered = tools(["map_read", "map_write", "map_retire"], { store: STORE, cwd: repo, commit: "c1c1c1c", by: "coder", writes: ["map/a/b"] });
    expect([...registered.keys()].sort()).toEqual(["map_read", "map_retire", "map_write"]);
    const call = (name: string, params: unknown) => registered.get(name)!.execute("call", params);

    expect((await call("map_write", { path: "map/a/b", text: "fact a.ts:1", description: "b" })).isError).toBeUndefined();
    const before = readStore(storeRoot(), STORE);
    expect(before.memories["map/a/b"]).toEqual(["fact a.ts:1\n(explored at c1c1c1c)"]);
    expect((await call("map_write", { path: "map/a/c", text: "other" })).isError).toBe(true);
    expect((await call("map_retire", { path: "map/a/c" })).isError).toBe(true);
    expect(readStore(storeRoot(), STORE)).toEqual(before);

    const listing = (await call("map_read", {})).content[0].text;
    expect(listing).toContain("map/a/b");
    expect(listing).toContain("map/a/c");
    expect((await call("map_read", { paths: ["map/a/b"] })).content[0].text).toContain(`[${(await facts(STORE, "map/a/b"))[0].id}]`);
    expect((await call("map_read", { paths: ["map/a/missing"] })).content[0].text).toContain("map/a/missing");
  });

  test("module_map_write writes and removes descriptions; a bad call writes nothing", async () => {
    const repo = makeRepo();
    for (const file of ["a.ts", "b.ts"]) writeFileSync(join(repo, file), "x\n");
    git(repo, "add", "-A");
    git(repo, "commit", "--quiet", "-m", "files");
    const write = tools(["module_map_write"], await mapToolContext(repo, "scout")).get("module_map_write")!;
    const call = (params: unknown) => write.execute("call", params);

    await call({ lines: [{ path: "a.ts", line: "the a module" }, { path: "b.ts", line: "the b module" }] });
    expect(await readModuleMap(repo)).toContain("the a module");
    expect(await readModuleMap(repo)).toContain("the b module");
    await call({ remove: ["b.ts"] });
    const afterRemove = await readModuleMap(repo);
    expect(afterRemove).not.toContain("the b module");
    expect(afterRemove).toContain("the a module");

    expect((await call({ lines: [{ path: "c.ts", line: "untracked" }] })).isError).toBe(true);
    expect((await call({})).isError).toBe(true);
    expect(await readModuleMap(repo)).toBe(afterRemove);
  });
});
