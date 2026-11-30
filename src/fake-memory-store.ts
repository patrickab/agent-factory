/**
 * A fake `memory-store` CLI for tests (`ls`, `read [--no-ids]`, `apply --ops`, `create`), never the real one.
 *
 * - `writeFakeMemoryStore(bin)` writes the script into `bin` (put it on PATH); stores live under `$FAKE_STORE_ROOT`,
 *   one JSON file per store: `{memories: {path: [fact texts, oldest first]}, docs: {path: text}}`
 * - `writeStore`/`readStore` set and read a store directly: a test's direct edit of it
 * - Output as the real CLI prints it: `directories: a, b`, `- <path> ...` lines; `## <path>` then the text; a missing
 *   path `## <path> — not_found: ...` with exit 0; an unknown directory exit 1
 * - Fact ids are `f<index>` counted from the newest: `update` of an id retires that fact and appends the new text as the
 *   newest, `retire` removes the fact (a memory without facts is gone); an unknown id fails `not_found`
 * - `descriptions` holds what an `add` or `describe` set, `fake` without one; `ls <store>` names the stores `<store>/<name>`
 *   in its `memory_stores:` line, `ls <store> <dir>` of a declared but empty directory prints `(empty)`
 * - A store with `dirs` is strict as the real one: `apply` to a path outside them fails `undeclared_directory`, an `add`
 *   that creates a memory needs a description; `create <store> <dir>...` creates the store when missing and declares them
 * - `ls` prints ` · updated <iso>` per memory: `updated[path]`, set to now (seconds, `Z`) by `add` and `update`,
 *   `2000-01-01T00:00:00Z` for a memory seeded without one; `retire` leaves it (the real CLI lowers it to the newest remaining fact)
 * - `$FAKE_STORE_LOG`, when set, gets one line per call: its arguments
 */
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export type FakeStore = { memories: Record<string, string[]>; docs: Record<string, string>; dirs?: string[]; descriptions?: Record<string, string>; updated?: Record<string, string> };

export function writeFakeMemoryStore(bin: string): void {
  mkdirSync(bin, { recursive: true });
  writeFileSync(
    join(bin, "memory-store"),
    `#!/usr/bin/env bun
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const args = process.argv.slice(2);
if (process.env.FAKE_STORE_LOG) appendFileSync(process.env.FAKE_STORE_LOG, args.join(" ") + "\\n");
const noIds = args.includes("--no-ids");
const [command, store, ...rest] = args.filter((arg) => arg !== "--no-ids");
const file = join(process.env.FAKE_STORE_ROOT, encodeURIComponent(store) + ".json");
if (!existsSync(file) && command !== "create") {
  console.error("error: not_found: no memory_store " + store);
  process.exit(1);
}
const data = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : { memories: {}, docs: {} };
const out = [];
const describe = (path) => data.descriptions?.[path] ?? "fake";
if (command === "create") {
  data.dirs = [...new Set([...(data.dirs ?? []), ...rest])];
  mkdirSync(process.env.FAKE_STORE_ROOT, { recursive: true });
  writeFileSync(file, JSON.stringify(data));
} else if (command === "ls") {
  const prefix = rest[0] === undefined ? "" : rest[0] + "/";
  const under = [...Object.keys(data.memories), ...Object.keys(data.docs)].filter((path) => path.startsWith(prefix));
  const isDeclared = prefix !== "" && (data.dirs ?? []).includes(rest[0]);
  if (under.length === 0 && isDeclared) out.push("(empty)");
  else if (under.length === 0 && prefix !== "") {
    console.error("error: not_found: no directory " + rest[0]);
    process.exit(1);
  }
  const dirs = new Set();
  const memories = [];
  const docs = [];
  for (const path of under) {
    const tail = path.slice(prefix.length);
    if (tail.includes("/")) dirs.add(prefix + tail.split("/")[0]);
    else if (path in data.docs) docs.push(path);
    else memories.push(path);
  }
  if (prefix === "") {
    const nested = readdirSync(process.env.FAKE_STORE_ROOT).map((name) => decodeURIComponent(name.replace(/\\.json$/, ""))).filter((name) => name.startsWith(store + "/") && !name.slice(store.length + 1).includes("/"));
    if (nested.length > 0) out.push("memory_stores: " + nested.join(", "));
  }
  if (dirs.size > 0) out.push("directories: " + [...dirs].join(", "));
  if (memories.length > 0) out.push("memories:", ...memories.map((path) => "- " + path + " — " + describe(path) + " · " + data.memories[path].length + " facts · updated " + (data.updated?.[path] ?? "2000-01-01T00:00:00Z")));
  if (docs.length > 0) out.push("documents:", ...docs.map((path) => "- " + path + " · 1 bytes"));
} else if (command === "read") {
  for (const path of rest) {
    if (path in data.docs) out.push("## " + path, data.docs[path]);
    else if (path in data.memories) out.push("## " + path + " — " + describe(path), ...[...data.memories[path]].reverse().map((text, index) => "- " + (noIds ? "" : "[f" + index + "] ") + text));
    else out.push("## " + path + " — not_found: no memory " + path);
  }
} else if (command === "apply") {
  const ops = JSON.parse(rest[rest.indexOf("--ops") + 1]);
  for (const op of ops) {
    if (data.dirs !== undefined && !data.dirs.includes(op.path.split("/")[0])) {
      console.log("failed " + op.op + " " + op.path + ": undeclared_directory: " + op.path.split("/")[0] + " is not a declared directory");
      process.exit(1);
    }
    if (data.dirs !== undefined && op.op === "add" && !(op.path in data.memories) && !op.description) {
      console.log("failed add " + op.path + ": invalid_op: add creates " + op.path + "; description required");
      process.exit(1);
    }
    if (op.description) (data.descriptions ??= {})[op.path] = op.description;
    if (op.op === "add" || op.op === "update") (data.updated ??= {})[op.path] = new Date().toISOString().replace(/\\.\\d+Z$/, "Z");
    if (op.op === "add") (data.memories[op.path] ??= []).push(op.text);
    else if (op.op === "write_doc") data.docs[op.path] = op.text;
    else if (!(op.path in data.memories)) {
      console.log("failed " + op.op + " " + op.path + ": not_found");
      process.exit(1);
    } else if (op.op === "update" || op.op === "retire") {
      const texts = data.memories[op.path];
      const index = texts.length - 1 - Number(String(op.id).slice(1));
      if (!/^f\\d+$/.test(String(op.id)) || index < 0) {
        console.log("failed " + op.op + " " + op.path + ": not_found: no fact " + op.id);
        process.exit(1);
      }
      texts.splice(index, 1);
      if (op.op === "update") texts.push(op.text);
      else if (texts.length === 0) delete data.memories[op.path];
    }
    out.push("ok " + op.op + " " + op.path);
  }
  writeFileSync(file, JSON.stringify(data));
} else {
  console.error("error: unknown command " + command);
  process.exit(2);
}
console.log(out.join("\\n"));
`,
  );
  chmodSync(join(bin, "memory-store"), 0o755);
}

function storeFile(root: string, store: string): string {
  return join(root, `${encodeURIComponent(store)}.json`);
}

export function writeStore(root: string, store: string, data: FakeStore): void {
  mkdirSync(root, { recursive: true });
  writeFileSync(storeFile(root, store), JSON.stringify(data));
}

export function readStore(root: string, store: string): FakeStore {
  const path = storeFile(root, store);
  return existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as FakeStore) : { memories: {}, docs: {} };
}
