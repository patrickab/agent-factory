/** The map tools (`map-tools.ts`) registered on a stand-in Pi, against the fake memory-store CLI. */
import { beforeEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { caseDir, makeRepo, useCoreFixture } from "../core-test-kit.ts";
import { readStore, writeFakeMemoryStore, writeStore } from "../fake-memory-store.ts";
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
  writeFakeMemoryStore(join(caseDir, "bin"));
  Object.assign(process.env, { PATH: `${join(caseDir, "bin")}:${process.env.PATH}`, FAKE_STORE_ROOT: storeRoot() });
});

describe("map tools", () => {
  test("write only the context's paths and read the listing and the facts", async () => {
    const repo = makeRepo();
    writeStore(storeRoot(), STORE, { memories: { "map/a/c": ["kept\n(explored at c0)"] }, docs: {}, dirs: ["map"], descriptions: { "map/a/c": "c" } });
    const registered = tools(["map_read", "map_write", "map_retire"], { store: STORE, cwd: repo, commit: "c1", writes: ["map/a/b"] });
    expect([...registered.keys()].sort()).toEqual(["map_read", "map_retire", "map_write"]);
    const call = (name: string, params: unknown) => registered.get(name)!.execute("call", params);

    expect((await call("map_write", { path: "map/a/b", text: "fact", description: "b" })).isError).toBeUndefined();
    const before = readStore(storeRoot(), STORE);
    expect(before.memories["map/a/b"]).toEqual(["fact\n(explored at c1)"]);
    expect((await call("map_write", { path: "map/a/c", text: "other" })).isError).toBe(true);
    expect((await call("map_retire", { path: "map/a/c" })).isError).toBe(true);
    expect(readStore(storeRoot(), STORE)).toEqual(before);

    const listing = (await call("map_read", {})).content[0].text;
    expect(listing).toContain("map/a/b");
    expect(listing).toContain("map/a/c");
    expect((await call("map_read", { paths: ["map/a/b"] })).content[0].text).toContain("[f0]");
    expect((await call("map_read", { paths: ["map/a/missing"] })).content[0].text).toContain("map/a/missing");
  });
});
