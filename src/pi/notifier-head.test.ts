import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkoutHead } from "./notifier.ts";

const SHA = "a".repeat(40);

const layouts: [string, (root: string) => void, string | null][] = [
  ["loose ref", (root) => {
    mkdirSync(join(root, ".git/refs/heads"), { recursive: true });
    writeFileSync(join(root, ".git/HEAD"), "ref: refs/heads/main\n");
    writeFileSync(join(root, ".git/refs/heads/main"), `${SHA}\n`);
  }, SHA],
  ["packed ref", (root) => {
    mkdirSync(join(root, ".git"), { recursive: true });
    writeFileSync(join(root, ".git/HEAD"), "ref: refs/heads/main\n");
    writeFileSync(join(root, ".git/packed-refs"), `# pack-refs\n${SHA} refs/heads/main\n`);
  }, SHA],
  ["missing ref", (root) => {
    mkdirSync(join(root, ".git"), { recursive: true });
    writeFileSync(join(root, ".git/HEAD"), "ref: refs/heads/main\n");
  }, null],
  [".git as a file", (root) => {
    mkdirSync(join(root, "wt-git"), { recursive: true });
    writeFileSync(join(root, "wt-git/HEAD"), `${SHA}\n`);
    writeFileSync(join(root, ".git"), `gitdir: ${join(root, "wt-git")}\n`);
  }, SHA],
];

test.each(layouts)("checkoutHead: %s", (_name, build, expected) => {
  const root = mkdtempSync(join(tmpdir(), "factory-head-test-"));
  try {
    build(root);
    expect(checkoutHead(root)).toBe(expected);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
