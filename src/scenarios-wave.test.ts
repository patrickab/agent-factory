/** Waves that land, end to end (`scenario-kit.ts`): real git, runners and `pi`; the model scripted. Outcome only. */
import { expect } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { planPoints } from "./feature-points.ts";
import { bash, events, scenario, verdict, write, writesNamed, type ToolCall } from "./scenario-kit.ts";
import { readWave } from "./waves.ts";

scenario(
  "S4 a wave of two chained tasks squashes onto the target, a parallel wave lands on top",
  writesNamed,
  async (c) => {
    await c.act("repos.add");
    const { wave: a } = await c.act("waves.start", {
      tag: "s4/a",
      title: "feat: wave a",
      request: "review",
      overrides: { squash: true },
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
    // A's squash is one commit on the target, its task commits kept under its ref; B is on the same line.
    expect(c.git("rev-list", "--count", `${doneA.merge.from}..${doneA.merge.to}`)).toBe("1");
    expect(c.git("rev-list", "--count", `${doneA.merge.from}..${doneA.merge.ref}`)).toBe("2");
    for (const file of ["b.txt", "c.txt", "d.txt"]) expect(c.git("show", `main:${file}`)).toBe(file);
    expect(c.git("rev-list", "--merges", "--count", "main")).toBe("0");
    // Exactly the two merges: no `interrupted` for a task or wave whose runner ended after its last state.
    await c.until(() => events(c.notices).length >= 2);
    expect(events(c.notices).sort()).toEqual([`wave:${a.id}:merged`, `wave:${b.id}:merged`].sort());
    expect(doneA.usage.cost).toBeGreaterThan(0);
    // A merged wave's task commits landed, squashed and maybe rebased: its removal needs no force.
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
    if (role === "reviewer") return prompt.startsWith("Review task y") ? [{ name: "read_diff", args: {} }] : verdict();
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
    await c.until(async () => (await readWave(wave.id)).fold.tasks.some((task) => task.key === "y" && task.taskId !== null));
    expect((await taskOf("x")).state).not.toBe("done");
    writeFileSync(join(c.dir, "release"), "");
    const waited = await c.wait({ wave: wave.id });
    expect([waited.timedOut, waited.attention]).toEqual([false, []]);
    const merged = (await c.act("waves.get", { id: wave.id })).wave;
    expect(merged.stage).toBe("merged");
    expect(c.git("log", "--format=%s", "main")).toBe("feat: edit b\nfeat: add b\ninit");
    expect(c.git("show", "main:b.txt")).toBe("edited by y");
    const { fold } = await readWave(wave.id);
    const yId = fold.tasks.find((task) => task.key === "y")?.taskId;
    const yReview = fold.taskReviews.find((review) => review.taskId === yId);
    expect(c.git("branch", "--contains", yReview?.base as string, "--list", fold.branch)).toBe("");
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
const fixes = (...paths: string[]): ToolCall[] => paths.map((path) => ({ name: "start_fix", args: { title: `fix: add ${path}`, request: `WRITE ${path}` } }));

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
    const { wave } = await c.act("waves.start", { tag: "s5", title: "feat: wave", request: "review", tasks: [{ key: "x", title: "feat: add b", request: "WRITE b.txt" }] });
    const waited = await c.wait({ wave: wave.id });
    expect([waited.timedOut, waited.attention]).toEqual([false, []]);
    const merged = (await c.act("waves.get", { id: wave.id })).wave;
    expect([merged.stage, merged.tasks.length]).toEqual(["merged", 2]);
    for (const file of ["b.txt", "e.txt"]) expect(c.git("show", `main:${file}`)).toBe(file);
    await c.until(() => events(c.notices).includes(`wave:${wave.id}:merged`));
    expect(events(c.notices)).toEqual([`wave:${wave.id}:fix`, `wave:${wave.id}:merged`]);
  },
  {},
  120_000,
);

scenario(
  "S5 with its fix tasks used up a rejecting fit review rejects the wave to the supervisor, once",
  (() => {
    let reviews = 0;
    return (call) => {
      if (call.role === "coder") return writesNamed(call);
      if (call.prompt.includes(FIT)) return verdict({ file: "b.txt", severity: "major", text: "FIT-MAJOR WRITE e.txt" });
      return ++reviews === 1 ? [...fixes("f1.txt", "f2.txt"), ...(verdict() as ToolCall[])] : verdict();
    };
  })(),
  async (c) => {
    await c.act("repos.add");
    const { wave } = await c.act("waves.start", { tag: "s5", title: "feat: wave", request: "review", tasks: [{ key: "x", title: "feat: add b", request: "WRITE b.txt" }] });
    const waited = await c.wait({ wave: wave.id });
    expect([waited.timedOut, waited.attention]).toEqual([false, [wave.id]]);
    const rejected = (await c.act("waves.get", { id: wave.id })).wave;
    expect([rejected.stage, rejected.tasks.length]).toEqual(["rejected", 4]);
    expect(c.git("rev-list", "--count", "main")).toBe("1");
    await c.until(() => events(c.notices).includes(`wave:${wave.id}:rejected`));
    expect(events(c.notices).sort()).toEqual([...Array(3).fill(`wave:${wave.id}:fix`), `wave:${wave.id}:rejected`]);
  },
  {},
  120_000,
);

const taskReviewCalls = (c: { calls: { role: string; prompt: string }[] }) => c.calls.filter((call) => call.role === "reviewer" && call.prompt.startsWith("Review task")).length;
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

scenario(
  "S13 a merged wave's points go onto its plan's list: the minors task's fixed ones closed, its left one open",
  (call) => {
    if (call.role === "reviewer") {
      const isFirstReview = !call.prompt.includes("MINOR-ONE") && call.prompt.includes("b.txt");
      return isFirstReview ? verdict({ file: "b.txt", severity: "minor", text: "MINOR-ONE" }, { file: "b.txt", severity: "minor", text: "MINOR-TWO" }) : verdict();
    }
    if (!call.prompt.includes("MINOR-ONE")) return writesNamed(call);
    const left = call.prompt.match(/\[(\w+)\][^\n]*MINOR-TWO/)?.[1];
    return [write("m.txt", "m\n"), { name: "factory_note", args: { kind: "left", point: left, text: "LEFT-WHY" } }];
  },
  async (c) => {
    await c.act("repos.add");
    const { wave } = await c.act("waves.start", { tag: "s13", title: "feat: wave", request: "review", plan: "plan", tasks: [{ key: "a", title: "feat: add b", request: "WRITE b.txt" }] });
    expect((await c.wait({ wave: wave.id })).timedOut).toBe(false);
    const done = (await c.act("waves.get", { id: wave.id })).wave;
    expect(done.stage).toBe("merged");
    const points = await planPoints("plan");
    const pointOf = (text: string) => points.find((point) => point.text === text);
    expect([pointOf("MINOR-ONE"), pointOf("MINOR-TWO")].map((point) => [point?.state, point?.why, point?.wave, point?.task])).toEqual([
      ["closed", null, "s13", "a"],
      ["open", "LEFT-WHY", "s13", "a"],
    ]);
    expect(done.points).toEqual({ fixed: 1, left: 1, open: 1, planOpen: 1 });
  },
  { store: { memories: {}, docs: {} } },
);
