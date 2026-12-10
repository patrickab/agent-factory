import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { caseDir, expectError, git, makeRepo, until, useCoreFixture } from "./core-test-kit.ts";
import { claimPreviewSlot, listPreviewSlots, previewPoolSize, releasePreviewSlot, type PreviewHolder } from "./preview-slots.ts";

/** The repository side of contract preview-slots section 2: serves what it sees; exits at once when `fail` exists. */
const RUNNER_STAND_IN = `import { existsSync, readFileSync } from "node:fs";
if (existsSync("fail")) process.exit(1);
const commit = Bun.spawnSync(["git", "rev-parse", "HEAD"]).stdout.toString().trim();
Bun.serve({
  hostname: "127.0.0.1",
  port: Number(process.env.PREVIEW_PORT),
  fetch: () => Response.json({ pid: process.pid, database: process.env.PREVIEW_DB, commit, page: readFileSync("page.txt", "utf8") }),
});
setInterval(() => { if (existsSync(process.env.PREVIEW_TEST_STOP)) process.exit(0); }, 50);
`;

/** Claims a slot in a process of its own, prints the claim, and releases once `releaseFile` exists. */
const HOLDER_SCRIPT = `import { existsSync } from "node:fs";
import { claimPreviewSlot, releasePreviewSlot } from ${JSON.stringify(join(import.meta.dir, "preview-slots.ts"))};
const [folder, releaseFile] = process.argv.slice(2);
console.log(JSON.stringify(await claimPreviewSlot({ folder, holder: { task: "other", role: "coder" } })));
while (!existsSync(releaseFile)) await Bun.sleep(20);
await releasePreviewSlot();
`;

interface Served {
  pid: number;
  database: string;
  commit: string;
  page: string;
}

const coder: PreviewHolder = { task: "t1", role: "coder" };
const runnerPids = new Set<number>();
let stopFile = "";

const isAlive = (pid: number): boolean => existsSync(`/proc/${pid}`);

// Registered before the fixture's hooks, so it runs while the case's environment still holds.
afterEach(async () => {
  await releasePreviewSlot();
  writeFileSync(stopFile, "");
  await until(() => [...runnerPids].every((pid) => !isAlive(pid)));
  runnerPids.clear();
});

useCoreFixture();

beforeEach(() => {
  stopFile = join(caseDir, "stop-runners");
  const portBase = 20_000 + Math.floor(Math.random() * 1000) * 30;
  Object.assign(process.env, { FACTORY_PREVIEW_SLOTS: "1", FACTORY_PREVIEW_PORT_BASE: String(portBase), PREVIEW_TEST_STOP: stopFile });
});

function previewRepo(restartFiles: string[] = []): string {
  const repo = makeRepo(false);
  const config = { preview_slot: { runner: ["bun", "serve.ts"], restart_files: restartFiles } };
  writeFileSync(join(repo, "factory.yaml"), Bun.YAML.stringify(config));
  writeFileSync(join(repo, "serve.ts"), RUNNER_STAND_IN);
  writeFileSync(join(repo, "page.txt"), "committed");
  git(repo, "add", "-A");
  git(repo, "commit", "--quiet", "-m", "preview");
  return repo;
}

async function served(url: string): Promise<Served> {
  const answer = (await (await fetch(url)).json()) as Served;
  runnerPids.add(answer.pid);
  return answer;
}

describe("previewPoolSize", () => {
  const cases: { memoryBytes: number; env: Record<string, string>; size: number }[] = [
    { memoryBytes: 16e9, env: {}, size: 1 },
    { memoryBytes: 32e9, env: {}, size: 2 },
    { memoryBytes: 63.9e9, env: {}, size: 2 },
    { memoryBytes: 64e9, env: {}, size: 4 },
    { memoryBytes: 66.6e9, env: {}, size: 4 },
    { memoryBytes: 16e9, env: { FACTORY_PREVIEW_SLOTS: "3" }, size: 3 },
  ];
  for (const { memoryBytes, env, size } of cases) {
    test(`${memoryBytes} bytes ${JSON.stringify(env)} -> ${size}`, () => {
      expect(previewPoolSize(env, memoryBytes)).toBe(size);
    });
  }
});

describe("claimPreviewSlot on a temp repository", () => {
  test("a claim serves the uncommitted working tree; only a restart_files change restarts the runner", async () => {
    const repo = previewRepo(["restart.txt"]);
    writeFileSync(join(repo, "page.txt"), "uncommitted");

    const first = await claimPreviewSlot({ folder: repo, holder: coder });
    const firstServed = await served(first.url);

    expect(firstServed).toMatchObject({ database: "factory_preview_1", commit: first.commit, page: "uncommitted" });
    expect(first.url).toBe(`http://127.0.0.1:${Number(process.env.FACTORY_PREVIEW_PORT_BASE) + 10}/`);
    expect(await listPreviewSlots()).toEqual({ slots: [{ slot: 1, url: first.url, state: "ready", repo, commit: first.commit, holder: coder }], queued: 0 });

    writeFileSync(join(repo, "page.txt"), "hot");
    const hotReload = await claimPreviewSlot({ folder: repo, holder: coder });
    expect({ restarted: hotReload.restarted, served: await served(hotReload.url) }).toMatchObject({ restarted: false, served: { pid: firstServed.pid, page: "hot" } });

    writeFileSync(join(repo, "restart.txt"), "x");
    const restart = await claimPreviewSlot({ folder: repo, holder: coder });
    const restartServed = await served(restart.url);
    expect(restart.restarted).toBe(true);
    expect(restartServed.pid).not.toBe(firstServed.pid);
    expect(isAlive(firstServed.pid)).toBe(false);

    expect(await releasePreviewSlot()).toBe(true);
    const [slot] = (await listPreviewSlots()).slots;
    expect(slot).toMatchObject({ state: "ready", commit: restart.commit, holder: null });
  });

  test("a repository without preview_slot is refused", async () => {
    await expectError(claimPreviewSlot({ folder: makeRepo(true), holder: coder }), "refused");
  });

  test("with every slot held a claim waits until the release, then gets the slot", async () => {
    const repo = previewRepo();
    const releaseFile = join(caseDir, "release-holder");
    const holderScript = join(caseDir, "holder.ts");
    writeFileSync(holderScript, HOLDER_SCRIPT);
    const holder = Bun.spawn(["bun", holderScript, repo, releaseFile], { env: { ...process.env }, stdout: "pipe", stderr: "inherit" });
    try {
      const reader = holder.stdout.getReader();
      const holderClaim = JSON.parse(new TextDecoder().decode((await reader.read()).value)) as { url: string };
      runnerPids.add((await served(holderClaim.url)).pid);

      const waiting = claimPreviewSlot({ folder: repo, holder: coder });
      await until(async () => (await listPreviewSlots()).queued === 1);
      expect((await listPreviewSlots()).slots[0]?.holder).toEqual({ task: "other", role: "coder" });

      writeFileSync(releaseFile, "");
      const claim = await waiting;
      expect(claim.slot).toBe(1);
      expect(await listPreviewSlots()).toMatchObject({ slots: [{ holder: coder }], queued: 0 });
    } finally {
      writeFileSync(releaseFile, "");
      await holder.exited;
    }
  });

  test("a runner that exits fails the claim and frees the hold", async () => {
    const repo = previewRepo();
    writeFileSync(join(repo, "fail"), "");

    await expectError(claimPreviewSlot({ folder: repo, holder: coder }), "failed");

    expect((await listPreviewSlots()).slots[0]).toMatchObject({ state: "failed", holder: null });
    expect(await releasePreviewSlot()).toBe(false);
  });
});
