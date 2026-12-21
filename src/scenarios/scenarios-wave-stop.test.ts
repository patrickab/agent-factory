/** Waves that conflict, stop, are told or block on gates, end to end (`scenario-kit.ts`): real git, runners and `pi`; the model scripted. Outcome only. */
import { expect } from "bun:test";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { bash, events, scenario, terminate, verdict, write, writesNamed, type Case, type Script } from "./scenario-kit.ts";
import { lockHeld } from "../base/lock.ts";
import { proofsDir } from "../wave/gates-prove.ts";
import { liveWaveRunners, readWave, wavePokePath } from "../wave/wave-store.ts";

/**
 * Task x writes `a.txt` and `b.txt`; the target gets a conflicting `a.txt` once x merged into the wave's branch, while
 * task y, which changes nothing, holds the wave from landing (`startConflicting`). The sync of the target into the
 * wave's branch then conflicts and is skipped, so the landing conflicts. The conflict task's coder resolves the markers
 * (`resolve`) or asks and waits (so the test can cancel it).
 */
function conflicting(resolve: boolean): { script: Script; targetChanged: PromiseWithResolvers<void> } {
  const targetChanged = Promise.withResolvers<void>();
  const script: Script = async ({ role, prompt }) => {
    if (role === "reviewer") return verdict();
    if (prompt.includes("WRITE a.txt")) return [write("a.txt", "x\n"), write("b.txt", "b\n")];
    if (prompt.includes("HOLD")) {
      await targetChanged.promise;
      return undefined;
    }
    if (prompt.includes("ANSWER")) return undefined;
    return resolve ? [bash("grep -q '^<<<<<<<' a.txt && printf 'resolved\\n' > a.txt")] : [{ name: "factory_ask_supervisor", args: { question: "which side?" } }];
  };
  return { script, targetChanged };
}

async function startConflicting(c: Case, targetChanged: PromiseWithResolvers<void>): Promise<{ id: string }> {
  await c.act("repos.add");
  const tasks = [
    { key: "x", title: "feat: a is x", request: "WRITE a.txt" },
    { key: "y", title: "feat: nothing", request: "HOLD" },
  ];
  const { wave } = await c.act("waves.start", { tag: "s6", title: "feat: wave", request: "review", tasks });
  const stateOf = async (key: string) => (await c.act("waves.get", { id: wave.id })).wave.tasks.find((task: { key: string }) => task.key === key)?.state;
  await c.until(async () => (await stateOf("x")) === "done");
  writeFileSync(join(c.repo, "a.txt"), "main\n");
  c.git("commit", "--quiet", "-am", "main's a");
  targetChanged.resolve();
  return wave;
}

const resolvingConflict = conflicting(true);
scenario("S6 a conflict with the target becomes a conflict task, whose resolution merges", resolvingConflict.script, async (c) => {
  const wave = await startConflicting(c, resolvingConflict.targetChanged);
  await c.act("tasks.wait", { wave: wave.id, timeoutMs: 60_000 });
  const merged = (await c.act("waves.get", { id: wave.id })).wave;
  expect(merged.stage).toBe("merged");
  expect(merged.tasks.map((task: { key: string }) => task.key)).toEqual(["x", "y", "conflict-1"]);
  expect(c.git("show", "main:a.txt")).toBe("resolved");
  expect(c.git("show", "main~1:a.txt")).toBe("main");
  expect(c.git("show", "main:b.txt")).toBe("b");
});

const askingConflict = conflicting(false);
scenario("S6 a cancelled conflict task restores the wave's branch, the wave blocks, the target stays", askingConflict.script, async (c) => {
  const wave = await startConflicting(c, askingConflict.targetChanged);
  await c.act("tasks.wait", { wave: wave.id, timeoutMs: 60_000 });
  const asking = (await c.act("waves.get", { id: wave.id })).wave.tasks.find((task: { key: string }) => task.key === "conflict-1");
  expect(asking.state).toBe("waiting_answer");
  const main = c.git("rev-parse", "main");
  await c.act("tasks.cancel", { id: asking.taskId });
  await c.act("tasks.wait", { wave: wave.id, timeoutMs: 60_000 });
  const blocked = (await c.act("waves.get", { id: wave.id })).wave;
  expect(blocked.stage).toBe("blocked");
  expect(c.git("rev-parse", "main")).toBe(main);
  expect(c.git("show", `${blocked.branch}:a.txt`)).toBe("x");
  expect(c.git("rev-list", "--count", `main..${blocked.branch}`)).toBe("1");
});

{
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  scenario(
    "S8 contracts.apply during a wave: the running task told once, the waiting one with its answer, the pending one at its start, the done one listed",
    async (call) => {
      if (call.role === "coder" && call.prompt.includes("WRITE r.txt")) await held;
      if (call.role === "coder" && call.prompt.includes("WRITE w.txt")) return [{ name: "factory_ask_supervisor", args: { question: "w?" } }];
      if (call.role === "coder" && call.prompt.includes("ANSWER-W")) return [write("w.txt", "w\n")];
      return writesNamed(call);
    },
    async (c) => {
      await c.act("repos.add");
      const { wave } = await c.act("waves.start", {
        tag: "s8",
        title: "feat: wave",
        request: "review",
        plan: "plan",
        contracts: ["api"],
        tasks: ["d", "r", "w"].map((key) => ({ key, title: `feat: add ${key}`, request: `WRITE ${key}.txt` })).concat({ key: "p", title: "feat: add p", request: "WRITE p.txt", after: ["w"] } as never),
      });
      const state = async (key: string) => (await c.act("waves.get", { id: wave.id })).wave.tasks.find((task: { key: string }) => task.key === key);
      await c.until(async () => (await state("d")).state === "done" && (await state("w")).state === "waiting_answer" && (await state("r")).state === "running");
      const asking = (await state("w")).taskId;
      await c.until(() => events(c.notices).includes(`task:${asking}:waiting_answer`));
      const applied = await c.act("contracts.apply", { plan: "plan", name: "api", op: { op: "update", path: "answer", id: "f0", text: "FACT-2" } });
      const keys = (tasks: { key: string }[]) => tasks.map((task) => task.key);
      expect([keys(applied.notified), keys(applied.kept), keys(applied.done)]).toEqual([["r"], ["w"], ["d"]]);
      release();
      await c.act("tasks.message", { id: (await state("w")).taskId, text: "ANSWER-W" });
      await c.act("tasks.wait", { wave: wave.id, timeoutMs: 60_000 });
      expect((await c.act("waves.get", { id: wave.id })).wave.stage).toBe("merged");
      const told = c.calls.filter((call) => call.role === "coder" && call.prompt.includes("FACT-2"));
      // The running one as a follow-up, the waiting one with its answer, in either order; the pending one reads the store at its start.
      expect(told.map((call) => call.prompt.includes("ANSWER-W")).sort()).toEqual([false, true]);
      expect(c.calls.some((call) => call.prompt.includes("WRITE p.txt") && call.prompt.includes("run/contract/api"))).toBe(true);
      await c.until(() => events(c.notices).includes(`wave:${wave.id}:merged`));
      expect(events(c.notices).sort()).toEqual([`task:${asking}:waiting_answer`, `wave:${wave.id}:contract`, `wave:${wave.id}:merged`].sort());
    },
    { store: { memories: { "run/contract/api/answer": ["{ok}"] }, docs: {} } },
  );
}

{
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  const results: string[] = [];
  scenario(
    "S9 a wave runner stopped mid-review: the notifier retries it once, which lands it; no resumed review sees an earlier review's tool output",
    ({ role, prompt }) => (role === "reviewer" ? [{ name: "read_diff", args: {} }] : prompt.includes("WRITE b.txt") ? [write("b.txt", "DIFF-SECRET\n")] : undefined),
    async (c) => {
      await c.act("repos.add");
      const before = c.git("rev-parse", "main");
      const { wave } = await c.act("waves.start", { tag: "s9", title: "feat: wave", request: "review", tasks: [{ key: "x", title: "feat: add b", request: "WRITE b.txt" }] });
      await c.until(() => results.length > 0);
      await terminate(wave.id);
      // The notifier retries the interrupted wave itself, once.
      await c.until(() => c.notices.length > 0);
      release();
      await c.act("tasks.wait", { wave: wave.id, timeoutMs: 60_000 });
      expect((await c.act("waves.get", { id: wave.id })).wave.stage).toBe("merged");
      expect([c.git("rev-parse", "main~1"), c.git("show", "main:b.txt")]).toEqual([before, "DIFF-SECRET"]);
      await c.until(() => c.notices.length > 1);
      expect(events(c.notices)).toEqual([`retry:${wave.id}`, `wave:${wave.id}:merged`]);
      // The review cut short and its retry (no fit pass for a one-task wave): the retry resumes the session with the
      // earlier tool result (read_diff), never its text.
      expect(results.every((result) => result.includes("DIFF-SECRET"))).toBe(true);
      const reviews = c.calls.filter((call) => call.role === "reviewer").map((call) => (JSON.parse(call.request) as { messages: { role: string }[] }).messages);
      expect(reviews.map((messages) => messages.filter((message) => message.role === "tool").length)).toEqual([0, 1]);
      for (const messages of reviews) expect(JSON.stringify(messages)).not.toContain("DIFF-SECRET");
    },
    {
      afterTool: async ({ role, prompt }) => {
        if (role !== "reviewer") return undefined;
        results.push(prompt);
        if (results.length > 1) return verdict();
        await held;
        return undefined;
      },
    },
  );
}

/** The suite fails while the tree holds `broken` (the target's fault) or `own` (the wave's). */
const SUITE_FAILS_ON_BREAKAGE = 'gates: []\nmerge_gates:\n  - [sh, -c, "test ! -e broken && test ! -e own"]\n';

const stageOf = async (c: Case, id: string): Promise<string> => (await c.act("waves.get", { id })).wave.stage;
const factoryRetries = async (id: string): Promise<number> => (await readWave(id)).events.filter((event) => event.kind === "note" && event.by === "retry").length;

/** Proves `main` and waits until the proof's runner and the wave runners it poked rested. */
async function proveMain(c: Case, pokedWave: string): Promise<void> {
  const { proof } = await c.act("gates.prove", { branch: "main" });
  const proofRunnerLock = join(proofsDir(), `${proof.id}.runner.lock`);
  await c.until(async () => {
    const isProofDone = !(await lockHeld(proofRunnerLock));
    return isProofDone && !existsSync(wavePokePath(pokedWave)) && (await liveWaveRunners(pokedWave)).length === 0;
  });
}

scenario(
  "S21 a wave blocked by its target's gates retries itself once the fixed target passes its proof; a wave broken by its own work is retried once per tip",
  writesNamed,
  async (c) => {
    await c.act("repos.add");
    writeFileSync(join(c.repo, "broken"), "x\n");
    c.git("add", "broken");
    c.git("commit", "--quiet", "-m", "break main");
    const { wave: inherited } = await c.act("waves.start", { tag: "s21a", title: "feat: b", request: "review", tasks: [{ key: "x", title: "feat: add b", request: "WRITE b.txt" }] });
    await c.until(async () => (await stageOf(c, inherited.id)) === "blocked");
    c.git("rm", "--quiet", "broken");
    c.git("commit", "--quiet", "-m", "fix main");
    await c.act("gates.prove", { branch: "main" });
    await c.until(async () => (await stageOf(c, inherited.id)) === "merged");
    expect(c.git("show", "main:b.txt")).toBe("b.txt");
    expect(await factoryRetries(inherited.id)).toBe(1);
    await c.until(() => events(c.notices).includes(`wave:${inherited.id}:note`));

    const { wave: own } = await c.act("waves.start", { tag: "s21b", title: "feat: own", request: "review", tasks: [{ key: "y", title: "feat: add own", request: "WRITE own" }] });
    await c.until(async () => (await stageOf(c, own.id)) === "blocked");
    // The first passing proof of the tip after the block: one retry, which blocks again on the wave's own file.
    await proveMain(c, own.id);
    expect([await stageOf(c, own.id), await factoryRetries(own.id)]).toEqual(["blocked", 1]);
    // The same tip proven again: no second retry.
    await proveMain(c, own.id);
    expect([await stageOf(c, own.id), await factoryRetries(own.id)]).toEqual(["blocked", 1]);
    expect(c.git("ls-tree", "--name-only", "main", "own")).toBe("");
  },
  { factory: SUITE_FAILS_ON_BREAKAGE },
  150_000,
);
