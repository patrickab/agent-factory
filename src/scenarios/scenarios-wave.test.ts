/** Waves that land, end to end (`scenario-kit.ts`): real git, runners and `pi`; the model scripted. Outcome only. */
import { expect } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { bash, events, scenario, verdict, write, writesNamed } from "./scenario-kit.ts";
import { readWave } from "../wave/wave-store.ts";

scenario(
  "S4 a wave of two chained tasks lands as one commit on the target, a parallel wave lands on top",
  writesNamed,
  async (c) => {
    await c.act("repos.add");
    const { wave: a } = await c.act("waves.start", {
      tag: "s4/a",
      title: "feat: wave a",
      request: "review",
      tasks: [
        { key: "x", title: "feat: add b", request: "WRITE b.txt" },
        { key: "y", title: "feat: add c", request: "WRITE c.txt", after: ["x"] },
      ],
    });
    const { wave: b } = await c.act("waves.start", { tag: "s4/b", title: "feat: wave b", request: "review", tasks: [{ key: "z", title: "feat: add d", request: "WRITE d.txt" }] });
    const waited = await c.wait({ tag: "s4" });
    expect([waited.timedOut, waited.attention]).toEqual([false, []]);
    const [doneA, doneB] = [(await c.act("waves.get", { id: a.id })).wave, (await c.act("waves.get", { id: b.id })).wave];
    expect([doneA.stage, doneB.stage]).toEqual(["merged", "merged"]);
    // A lands as one commit on the target, its task commits kept under its ref; B is on the same line.
    expect(c.git("rev-list", "--count", `${doneA.merge.from}..${doneA.merge.to}`)).toBe("1");
    expect(c.git("rev-list", "--count", `${doneA.merge.from}..${doneA.merge.ref}`)).toBe("2");
    for (const file of ["b.txt", "c.txt", "d.txt"]) expect(c.git("show", `main:${file}`)).toBe(file);
    expect(c.git("rev-list", "--merges", "--count", "main")).toBe("0");
    // Exactly the two merges: no `interrupted` for a task or wave whose runner ended after its last state.
    await c.until(() => events(c.notices).length >= 2);
    expect(events(c.notices).sort()).toEqual([`wave:${a.id}:merged`, `wave:${b.id}:merged`].sort());
    expect(doneA.usage.cost).toBeGreaterThan(0);
    // A merged wave's task commits landed as one commit: its removal needs no force.
    expect(await c.act("waves.remove", { id: a.id })).toEqual({ removed: a.id });
  },
);

/** Holds every task's merge until `$HOME/release` exists. */
const TASK_GATE_WAITS_FOR_RELEASE = `task_gates:\n  - [sh, -c, 'while [ ! -f "$HOME/release" ]; do sleep 0.1; done']\n`;

/** The diffs y's reviewer read (`read_diff`). */
const yDiffs: string[] = [];

scenario(
  "S4b a task after another starts on its reviewed change and lands after it",
  ({ role, prompt }) => {
    if (role === "reviewer") return /^Review task y/m.test(prompt) ? [{ name: "read_diff", args: {} }] : verdict();
    if (prompt.includes("EDIT b.txt")) return [write("b.txt", "edited by y\n")];
    return writesNamed({ role, prompt, request: "" });
  },
  async (c) => {
    await c.act("repos.add");
    const { wave } = await c.act("waves.start", {
      tag: "s4b",
      title: "feat: wave",
      request: "review",
      tasks: [
        { key: "x", title: "feat: add b", request: "WRITE b.txt" },
        { key: "y", title: "feat: edit b", request: "EDIT b.txt", after: ["x"] },
      ],
    });
    const taskOf = async (key: string) => (await c.act("waves.get", { id: wave.id })).wave.tasks.find((task: { key: string }) => task.key === key);
    await c.until(async () => (await readWave(wave.id)).fold.tasks.some((task) => task.key === "y" && task.started));
    expect((await taskOf("x")).state).not.toBe("done");
    writeFileSync(join(c.dir, "release"), "");
    const waited = await c.wait({ wave: wave.id });
    expect([waited.timedOut, waited.attention]).toEqual([false, []]);
    const merged = (await c.act("waves.get", { id: wave.id })).wave;
    expect(merged.stage).toBe("merged");
    // One commit on the target, the task commits kept under the wave's ref.
    expect(c.git("log", "--format=%s", "main")).toBe("feat: wave\ninit");
    expect(c.git("log", "--reverse", "--format=%s", `${merged.merge.from}..${merged.merge.ref}`)).toBe("feat: add b\nfeat: edit b");
    expect(c.git("rev-parse", "main^{tree}")).toBe(c.git("rev-parse", `${merged.merge.ref}^{tree}`));
    expect(c.git("show", "main:b.txt")).toBe("edited by y");
    const { fold } = await readWave(wave.id);
    const yId = fold.tasks.find((task) => task.key === "y")?.id;
    const yReview = fold.taskReviews.find((review) => review.taskId === yId);
    expect(c.git("rev-list", merged.merge.ref).split("\n")).not.toContain(yReview?.base);
    expect(yDiffs).toHaveLength(1);
    expect(yDiffs[0]).toContain("+edited by y");
    expect(yDiffs[0]).toContain("-b.txt");
    expect(yDiffs[0]).not.toContain("new file mode");
  },
  {
    factory: TASK_GATE_WAITS_FOR_RELEASE,
    afterTool: ({ role, prompt }) => {
      if (role !== "reviewer") return undefined;
      yDiffs.push(prompt);
      return verdict();
    },
  },
  120_000,
);

/** The fit pass's prompt; a task review's may name the fit too (a fix task's title). */
const FIT = "Review how the tasks of the wave";

scenario(
  "S5 a rejecting fit review adds a fix task, the wave builds again and merges",
  (() => {
    let fits = 0;
    return (call) => {
      if (call.role === "reviewer") return call.prompt.includes(FIT) && ++fits === 1 ? verdict({ file: "b.txt", severity: "major", text: "FIT-MAJOR WRITE e.txt" }) : verdict();
      return writesNamed(call);
    };
  })(),
  async (c) => {
    await c.act("repos.add");
    const { wave } = await c.act("waves.start", { tag: "s5", title: "feat: wave", request: "review", tasks: [{ key: "x", title: "feat: add b", request: "WRITE b.txt" }, { key: "y", title: "feat: add c", request: "WRITE c.txt" }] });
    const waited = await c.wait({ wave: wave.id });
    expect([waited.timedOut, waited.attention]).toEqual([false, []]);
    const merged = (await c.act("waves.get", { id: wave.id })).wave;
    expect([merged.stage, merged.tasks.length]).toEqual(["merged", 3]);
    for (const file of ["b.txt", "c.txt", "e.txt"]) expect(c.git("show", `main:${file}`)).toBe(file);
    await c.until(() => events(c.notices).includes(`wave:${wave.id}:merged`));
    expect(events(c.notices)).toEqual([`wave:${wave.id}:fix`, `wave:${wave.id}:merged`]);
  },
  {},
  120_000,
);

scenario(
  "S5 with its fix tasks used up a rejecting fit review blocks the wave to the supervisor, once",
  (call) => {
    if (call.role === "coder") return writesNamed(call);
    return call.prompt.includes(FIT) ? verdict({ file: "b.txt", severity: "major", text: "FIT-MAJOR WRITE e.txt" }) : verdict();
  },
  async (c) => {
    await c.act("repos.add");
    const { wave } = await c.act("waves.start", { tag: "s5", title: "feat: wave", request: "review", tasks: [{ key: "x", title: "feat: add b", request: "WRITE b.txt" }, { key: "y", title: "feat: add c", request: "WRITE c.txt" }] });
    const waited = await c.wait({ wave: wave.id });
    expect([waited.timedOut, waited.attention]).toEqual([false, [wave.id]]);
    const rejected = (await c.act("waves.get", { id: wave.id })).wave;
    expect([rejected.stage, rejected.reason, rejected.tasks.length]).toEqual(["blocked", "rejected", 5]);
    expect(c.git("rev-list", "--count", "main")).toBe("1");
    await c.until(() => events(c.notices).includes(`wave:${wave.id}:blocked`));
    expect(events(c.notices).sort()).toEqual([`wave:${wave.id}:blocked`, ...Array(3).fill(`wave:${wave.id}:fix`)]);
  },
  {},
  120_000,
);

const taskReviewCalls = (c: { calls: { role: string; prompt: string }[] }) => c.calls.filter((call) => call.role === "reviewer" && /^Review task/m.test(call.prompt)).length;
/** Fails the first two runs in each worktree (a run and its rerun): every task's first merge gets a `gates` round. */
const TASK_GATE_FAILS_ONCE = `task_gates:\n  - [sh, -c, 'f="$HOME/gate-$(basename "$PWD")"; n=$(cat "$f" 2>/dev/null || echo 0); echo $((n+1)) > "$f"; test "$n" -ge 2']\n`;

scenario(
  "S6 an approved task whose round changed nothing (gates failed, rebased onto the moved wave branch) merges unreviewed",
  writesNamed,
  async (c) => {
    await c.act("repos.add");
    const { wave } = await c.act("waves.start", {
      tag: "s6",
      title: "feat: wave",
      request: "review",
      tasks: [
        { key: "x", title: "feat: add b", request: "WRITE b.txt" },
        { key: "y", title: "feat: add c", request: "WRITE c.txt" },
      ],
    });
    const waited = await c.wait({ wave: wave.id });
    expect([waited.timedOut, waited.attention]).toEqual([false, []]);
    expect((await c.act("waves.get", { id: wave.id })).wave.stage).toBe("merged");
    for (const file of ["b.txt", "c.txt"]) expect(c.git("show", `main:${file}`)).toBe(file);
    expect(taskReviewCalls(c)).toBe(2);
  },
  { factory: TASK_GATE_FAILS_ONCE },
  120_000,
);

/** Fails, naming `red.test.ts` failed alone too (`changed-tests.ts`'s trailer), until `$HOME/green` exists: in the task's worktree and on its base. */
const TASK_GATE_RED_ON_BASE = `task_gates:\n  - [sh, -c, 'echo "gate-reruns: {\\"flaky\\": [], \\"reran\\": [\\"red.test.ts\\"]}"; test -f "$HOME/green"']\n`;

scenario(
  "S6b a task whose merge gate fails on a test that fails on its base too is not charged: the wave blocks naming it, a retry merges",
  writesNamed,
  async (c) => {
    await c.act("repos.add");
    const { wave } = await c.act("waves.start", { tag: "s6", title: "feat: wave", request: "review", overrides: { maxRounds: 1 }, tasks: [{ key: "x", title: "feat: add b", request: "WRITE b.txt" }] });
    const blockedWait = await c.wait({ wave: wave.id });
    expect(blockedWait.timedOut).toBe(false);
    expect(blockedWait.attention).toContain(wave.id);
    const blocked = (await c.act("waves.get", { id: wave.id })).wave;
    expect([blocked.stage, blocked.reason]).toEqual(["blocked", "infra"]);
    expect(blocked.detail).toContain("red.test.ts");
    const task = await c.act("tasks.get", { id: blocked.tasks[0].taskId });
    expect([task.state, task.round]).toEqual(["waiting_approve", 1]);

    writeFileSync(join(c.dir, "green"), "");
    await c.act("waves.retry", { id: wave.id });
    const mergedWait = await c.wait({ wave: wave.id });
    expect([mergedWait.timedOut, mergedWait.attention]).toEqual([false, []]);
    expect((await c.act("waves.get", { id: wave.id })).wave.stage).toBe("merged");
    expect(c.git("show", "main:b.txt")).toBe("b.txt");
  },
  { factory: TASK_GATE_RED_ON_BASE },
  120_000,
);

scenario(
  "S6 a task whose conflict resolution changed its diff is reviewed again",
  ({ role, prompt }) => {
    if (role === "reviewer") return verdict();
    const branch = prompt.match(/git rebase (refs\/heads\/\S+)`/)?.[1];
    if (branch !== undefined) return [bash(`git rebase ${branch}; printf 'x\\ny\\n' > b.txt; git add b.txt; GIT_EDITOR=true git rebase --continue`)];
    const [, path, content] = prompt.match(/PUT (\S+) (\S+)/) ?? [];
    return path === undefined ? undefined : [write(path, `${content}\n`)];
  },
  async (c) => {
    await c.act("repos.add");
    const { wave } = await c.act("waves.start", {
      tag: "s6",
      title: "feat: wave",
      request: "review",
      tasks: [
        { key: "x", title: "feat: b is x", request: "PUT b.txt x" },
        { key: "y", title: "feat: b is y", request: "PUT b.txt y" },
      ],
    });
    const waited = await c.wait({ wave: wave.id });
    expect([waited.timedOut, waited.attention]).toEqual([false, []]);
    expect(c.git("show", "main:b.txt")).toBe("x\ny");
    expect(taskReviewCalls(c)).toBe(3);
  },
  {},
  120_000,
);
