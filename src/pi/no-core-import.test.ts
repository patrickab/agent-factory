// The plugin reaches the core through the CLI child: no module under src/pi/ may import the action table
// (`actions/namespaces.ts`, which core.ts re-exports) at runtime.
import { expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const SRC = join(import.meta.dirname, "..");
const CORE = join(SRC, "actions", "namespaces.ts");
const transpiler = new Bun.Transpiler({ loader: "ts" });

/** The runtime (not type-only) relative imports of a source file. */
const runtimeImports = (file: string): string[] =>
  transpiler
    .scanImports(readFileSync(file, "utf8"))
    .filter((found) => found.path.startsWith("."))
    .map((found) => resolve(dirname(file), found.path))
    .filter((path) => existsSync(path));

/** A runtime import chain from `entry` to the action table (`namespaces.ts`), or null. */
function chainToCore(entry: string, seen = new Set<string>()): string[] | null {
  if (entry === CORE) return [entry];
  if (seen.has(entry)) return null;
  seen.add(entry);
  for (const next of runtimeImports(entry)) {
    const chain = chainToCore(next, seen);
    if (chain !== null) return [entry, ...chain];
  }
  return null;
}

test("no plugin module imports core.ts at runtime", () => {
  const plugin = readdirSync(import.meta.dirname).filter((name) => name.endsWith(".ts") && !name.includes(".test."));
  const reaching = plugin.map((name) => chainToCore(join(import.meta.dirname, name))).filter((chain) => chain !== null);
  expect(reaching.map((chain) => chain.map((path) => path.slice(SRC.length + 1)).join(" -> "))).toEqual([]);
});

test("the check sees a runtime chain to core.ts", () => {
  expect(chainToCore(join(SRC, "actions", "factory-tool.ts"))).not.toBeNull();
});
