import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readMapUse, recordMapUse, type MapUse } from "./map-use.ts";

let root: string;
const savedRoot = process.env.MEMORY_STORE_ROOT;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "map-use-"));
  process.env.MEMORY_STORE_ROOT = root;
});
afterEach(() => {
  if (savedRoot === undefined) delete process.env.MEMORY_STORE_ROOT;
  else process.env.MEMORY_STORE_ROOT = savedRoot;
  rmSync(root, { recursive: true, force: true });
});

const uses: MapUse[] = [
  { kind: "delivered", role: "coder", session: "s1", directory: "", overview: "none" },
  { kind: "read", role: "coder", session: "s1", directory: "src/pi", overview: "stale" },
  { kind: "write", role: "scout", session: "", author: "scout-1", directory: "src", outcome: "refused" },
  { kind: "note", role: "scout", session: "", author: "scout-1", path: "src/a.ts", outcome: "confirm" },
];

test("uses are read back in order with their fields", async () => {
  mkdirSync(join(root, "plan"));
  await recordMapUse("plan", uses.slice(0, 2));
  await recordMapUse("plan", uses.slice(2));
  const entries = await readMapUse("plan");
  expect(entries.map((entry) => ({ ...entry, at: undefined }))).toEqual(uses.map((use) => ({ ...use, at: undefined })));
  expect(entries.every((entry) => entry.at !== "")).toBe(true);
});

test("nothing is read without a log", async () => {
  expect(await readMapUse("plan")).toEqual([]);
});

test("nothing is recorded without a plan or its store folder", async () => {
  await recordMapUse(null, uses);
  await recordMapUse("missing", uses);
  expect(existsSync(join(root, "missing"))).toBe(false);
  expect(await readMapUse("missing")).toEqual([]);
});
