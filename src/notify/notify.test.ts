import { expect, test } from "bun:test";
import { card } from "../views/cards.ts";
import type { TaskView } from "../core.ts";
import { orchestratorQuestionKey, pendingNotices, type Notice, type NoticeWave } from "./notify.ts";
import type { WaveView } from "../answers.ts";
import { SESSION, TASK_ID, WAVE_ID, proof, task as fixtureTask, wave as fixtureWave, waveTask } from "../views/view-fixtures.ts";

const task = (over: Partial<TaskView> = {}) => fixtureTask({ origin: SESSION, running: false, ...over });
const wave = (over: Partial<WaveView> = {}, events: { kind: string }[] = [{ kind: "tasks" }, { kind: "stage" }]): NoticeWave => ({ view: fixtureWave({ running: false, ...over }), events });
const keys = (notices: { key: string }[]) => notices.map((notice) => notice.key);

test("each attention state of a task or wave is one notice to its origin, the request stays out; resting or origin-less ones say nothing", () => {
  const tasks: Partial<TaskView>[] = [{ state: "waiting_answer", question: "Which branch?" }, { state: "blocked" }, { state: "waiting_approve" }, { state: "running", interrupted: true }];
  for (const over of tasks) {
    const notices = pendingNotices([task(over)], []);
    expect(notices.map((notice) => notice.origin)).toEqual([SESSION]);
  }
  const waves: NoticeWave[] = [
    wave({ stage: "blocked", reason: "rejected" }),
    wave({ stage: "blocked", reason: "gates" }),
    wave({ stage: "merged" }),
    wave({ stage: "reviewing", interrupted: true }),
    wave({ stuck: true, tasks: [waveTask("a", "cancelled"), waveTask("b", "pending", ["a"])] }),
    wave({ stage: "queued", stuck: true, after: [WAVE_ID] }),
  ];
  for (const input of waves) {
    const notices = pendingNotices([], [input]);
    expect(notices.map((notice) => notice.origin)).toEqual([SESSION]);
    expect(notices[0].text).not.toContain("SECRET-REQUEST");
  }
  const silent = [
    ...[{ state: "running" as const }, { state: "blocked" as const, running: true }, { state: "done" as const }, { state: "cancelled" as const }, { state: "blocked" as const, origin: null }].map((over) => pendingNotices([task(over)], [])),
    ...[wave(), wave({ stage: "reviewing", running: true }), wave({ stage: "cancelled" }), wave({ stage: "queued", tasks: [] }), wave({ stage: "merged", origin: null })].map((input) => pendingNotices([], [input])),
  ];
  expect(silent.flat()).toEqual([]);
});

test("the same event keeps its key; a new round or a new rejection is a new key", () => {
  const blocked = keys(pendingNotices([task({ state: "blocked" })], []));
  expect(keys(pendingNotices([task({ state: "blocked" })], []))).toEqual(blocked);
  expect(keys(pendingNotices([task({ state: "blocked", round: 2, at: "2025-01-02T11:00:00.000Z" })], []))).not.toEqual(blocked);
  const rejected = keys(pendingNotices([], [wave({ stage: "blocked", reason: "rejected" })]));
  expect(keys(pendingNotices([], [wave({ stage: "blocked", reason: "rejected" })]))).toEqual(rejected);
  const later = wave({ stage: "blocked", reason: "rejected" }, [{ kind: "tasks" }, { kind: "stage" }, { kind: "review" }, { kind: "stage" }]);
  expect(keys(pendingNotices([], [later]))).not.toEqual(rejected);
});

test("a wave's task speaks only while its wave builds", () => {
  const own = task({ state: "waiting_answer", wave: WAVE_ID });
  expect(pendingNotices([own], [wave()])).toHaveLength(1);
  expect(pendingNotices([task({ state: "blocked", wave: WAVE_ID })], [wave({ stage: "reviewing", running: true })])).toEqual([]);
  expect(keys(pendingNotices([task({ state: "blocked", wave: WAVE_ID })], [wave({ stage: "blocked", reason: "rejected" })]))).toEqual(keys(pendingNotices([], [wave({ stage: "blocked", reason: "rejected" })])));
});

test("an interrupted wave is one notice for it and its interrupted tasks, also after a supervisor's update; a runner's event after it is a new one", () => {
  const tasks = [waveTask("a", "running", [], TASK_ID)];
  const interrupted = (events: { kind: string }[]) => wave({ interrupted: true, tasks }, events);
  const first = pendingNotices([task({ wave: WAVE_ID, interrupted: true })], [interrupted([{ kind: "tasks" }, { kind: "stage" }])]);
  expect(first).toHaveLength(1);
  expect(keys(pendingNotices([], [interrupted([{ kind: "tasks" }, { kind: "stage" }, { kind: "update" }])]))).toEqual(keys(first));
  expect(keys(pendingNotices([], [interrupted([{ kind: "tasks" }, { kind: "stage" }, { kind: "update" }, { kind: "task" }])]))).not.toEqual(keys(first));
});

test("a coder's question in an orchestrated wave reaches the supervisor only once the orchestrator passes it on", () => {
  const asking = task({ state: "waiting_answer", wave: WAVE_ID });
  const orchestrated = (events: { kind: string }[]) => wave({ goal: "deliver a thing" }, events);
  expect(pendingNotices([asking], [orchestrated([{ kind: "tasks" }, { kind: "stage" }])])).toEqual([]);
  const passedOn = pendingNotices([asking], [orchestrated([{ kind: "tasks" }, { kind: "stage" }, { kind: "note", text: "Which branch?", taskId: TASK_ID, by: "orchestrator" } as { kind: string }])]);
  expect(passedOn.map((notice) => notice.needsAnswer)).toEqual([true]);
});

test("a task blocked after its rounds in an orchestrated wave reaches the supervisor once the orchestrator ruled, or after two rulings at once", () => {
  const blocked = task({ state: "blocked", reason: "max_rounds: gates", at: "t2", wave: WAVE_ID });
  const orchestrated = (rulings: string[]) => wave({ goal: "deliver a thing", tasks: [waveTask("a", "blocked", [], TASK_ID)] }, [{ kind: "tasks" }, { kind: "stage" }, ...rulings.map((at) => ({ kind: "ruling", key: "a", at }) as { kind: string })]);
  const cases: [string, string[], number][] = [
    ["not ruled yet", [], 0],
    ["ruled on this block", ["t3"], 1],
    ["ruled twice on earlier blocks", ["t0", "t1"], 1],
  ];
  for (const [name, rulings, count] of cases) expect([name, pendingNotices([blocked], [orchestrated(rulings)]).length]).toEqual([name, count]);
});

test("a wave whose own suites failed goes to its orchestrator first; a failed gate proof, a ruled one or one without a goal reaches the supervisor", () => {
  const failedGate = { kind: "gate", steps: [{ argv: ["false"], exitCode: 1, killed: false, durationMs: 0, outputTail: "" }] } as { kind: string };
  const stage = { kind: "stage", stage: "blocked", reason: "gates", at: "t2" } as { kind: string };
  const ruling = (at: string) => ({ kind: "ruling", key: null, at }) as { kind: string };
  const blocked = (over: Partial<WaveView>, events: { kind: string }[]) => wave({ stage: "blocked", reason: "gates", ...over }, [{ kind: "tasks" }, ...events]);
  const goal = { goal: "deliver a thing" };
  const cases: [string, NoticeWave, number][] = [
    ["not ruled yet", blocked(goal, [failedGate, stage]), 0],
    ["ruled on this block", blocked(goal, [failedGate, stage, ruling("t3")]), 1],
    ["ruled twice before", blocked(goal, [ruling("t0"), ruling("t1"), failedGate, stage]), 1],
    ["without a goal", blocked({}, [failedGate, stage]), 1],
    ["a failed gate proof", blocked(goal, [stage]), 1],
  ];
  for (const [name, input, count] of cases) expect([name, pendingNotices([], [input]).length]).toEqual([name, count]);
});

test("a merged wave's notice carries its own tasks with their commits and starts a turn only when it ends its milestone (the waves under its tag prefix)", () => {
  const merge = { at: "t", from: "a", to: "b", subjects: ["feat: one", "fix: two"] };
  const tasks = [{ ...waveTask("a", "done"), title: "feat: one", merged: "1234567890abcdef" }, waveTask("b", "cancelled")];
  const merged = wave({ stage: "merged", tag: "p/m1/w1", merge, plan: null, tasks });
  const others: [string, Partial<WaveView>, boolean][] = [
    ["a sibling still open", { tag: "p/m1/w2", stage: "reviewing" }, false],
    ["a sibling cancelled", { tag: "p/m1/w2", stage: "cancelled" }, true],
    ["an open wave of another milestone", { tag: "p/m2/w1", stage: "reviewing" }, true],
    ["an open wave of another session", { tag: "p/m1/w2", stage: "reviewing", origin: "other" }, true],
  ];
  for (const [, over, startsTurn] of others) {
    const [notice] = pendingNotices([], [merged, wave(over)]);
    expect(notice.startsTurn === true).toBe(startsTurn);
  }
  const [alone] = pendingNotices([], [merged]);
  expect(alone.card.tasks).toEqual([
    { key: "a", title: "feat: one", state: "done", commit: { sha: "12345678", subject: "feat: one" } },
    { key: "b", title: "the b", state: "cancelled" },
  ]);
  expect(alone.card.rows?.some((row) => row.label === "commit" || row.label === "tasks")).toBe(false);
  const oneSegment = pendingNotices([], [wave({ stage: "merged", tag: "m1" }), wave({ stage: "reviewing", tag: "m2" })]);
  expect(oneSegment[0].startsTurn).toBeUndefined();
});

test("an informing wave notice that ends no milestone is one line with tag, state and open points; a ruling keeps its whole text", () => {
  const points = { open: 3, planOpen: 5, fixed: 0, left: 0 };
  const merge = { at: "t", from: "a", to: "b", subjects: ["feat: one"] };
  const question = { kind: "note", text: "Which branch?\nmain or dev", by: "orchestrator" } as { kind: string };
  const cases: [string, NoticeWave, boolean, string[]][] = [
    ["merged", wave({ stage: "merged", tag: "p/m", merge, points }), true, ["p/m", "merged", "3 of this wave"]],
    ["cancelled", wave({ stage: "cancelled", tag: "p/c", detail: "stacked on\na cancelled wave", points }), true, ["p/c", "cancelled", "3 of this wave"]],
    ["blocked", wave({ stage: "blocked", reason: "gates", detail: "gates failed\nsecond line" }), false, ["gates failed\nsecond line"]],
    ["question", wave({ goal: "deliver a thing" }, [{ kind: "tasks" }, { kind: "stage" }, question]), false, ["Which branch?\nmain or dev"]],
  ];
  const openSibling = wave({ stage: "reviewing", tag: "p/open", id: "f".repeat(WAVE_ID.length) });
  for (const [name, input, isOneLine, holds] of cases) {
    const [notice] = pendingNotices([], [input, openSibling]);
    expect([name, notice.text.includes("\n")]).toEqual([name, !isOneLine]);
    for (const part of holds) expect(notice.text).toContain(part);
    expect(notice.text).not.toContain("feat: one");
  }
});

test("a milestone whose last open wave is cancelled after the others merged wakes the supervisor", () => {
  const merged = wave({ stage: "merged", tag: "p/m1/w1", plan: null });
  const cancelled = wave({ stage: "cancelled", tag: "p/m1/w2", plan: null, id: "c".repeat(WAVE_ID.length) });
  expect(pendingNotices([], [merged, cancelled]).some((notice) => notice.startsTurn === true && notice.key.includes(cancelled.view.id))).toBe(true);
});

test("a cancelled wave with a detail is said, one without is not", () => {
  const withDetail = wave({ stage: "cancelled", tag: "p/a", detail: "a wave it is stacked on was cancelled", id: "d".repeat(WAVE_ID.length) });
  const without = wave({ stage: "cancelled", tag: "p/b", id: "e".repeat(WAVE_ID.length) });
  expect(keys(pendingNotices([], [withDetail, without]))).toEqual([`wave:${withDetail.view.id}:cancelled:1`]);
});

test("a contract event with done tasks is one notice naming each changed part with its old and new text; an addition alone or none says nothing", () => {
  const changes = [
    { path: "core.md", section: "Design", old: "before", new: "after" },
    { path: "extra.md", old: null, new: "added text" },
  ];
  const [notice] = pendingNotices([], [wave({}, [{ kind: "tasks" }, { kind: "contract", name: "core", paths: ["core.md", "extra.md"], changes, done: ["a"] } as { kind: string }])]);
  expect(notice.key).toBe(`wave:${WAVE_ID}:contract:1`);
  const rows = notice.card.rows ?? [];
  expect(rows.slice(0, 5).map((row) => row.label)).toEqual(["changed", "old", "new", "added", "new"]);
  expect(rows[0].text).toContain("core.md");
  expect(rows[0].text).toContain("Design");
  expect(rows.slice(1, 3).map((row) => row.text)).toEqual(["before", "after"]);
  expect(rows[4].text).toBe("added text");
  expect(rows[5]).toEqual({ label: "done tasks", text: "a" });

  const none = { kind: "contract", name: "core", paths: ["core.md"], changes, done: [] };
  expect(pendingNotices([], [wave({}, [none])])).toEqual([]);
});

test("a merged wave with points shows its minors and open points instead of findings; the notice ending its milestone holds nothing of the other wave", () => {
  const merge = { at: "t", from: "a", to: "b", subjects: [] };
  const minors = [{ round: 1, file: "src/a.ts", line: 3, text: "rename x" }];
  const notes = [{ kind: "risk" as const, text: "slow path", task: "core" }];
  const label = (notice: { card: { rows?: { label: string }[] } }) => notice.card.rows?.map((row) => row.label) ?? [];
  const text = (notice: { card: { rows?: { label: string; text: string }[] } }, name: string) => notice.card.rows?.find((row) => row.label === name)?.text ?? "";
  const cases: [Partial<WaveView>, { findings: number; minors: string[] | null; open: string[] | null }][] = [
    [{ points: { fixed: 2, left: 1, open: 3, planOpen: 7 } }, { findings: 0, minors: ["2", "1"], open: ["3", "7"] }],
    [{ points: null }, { findings: 2, minors: null, open: null }],
    [{ points: { fixed: 0, left: 0, open: 1, planOpen: 1 } }, { findings: 0, minors: null, open: ["1"] }],
  ];
  for (const [over, expected] of cases) {
    const [notice] = pendingNotices([], [wave({ stage: "merged", tag: "p/m1/w1", merge, minors, notes, ...over })]);
    expect(notice.card.findings?.length ?? 0).toBe(expected.findings);
    for (const [name, numbers] of [["minors", expected.minors], ["open points", expected.open]] as const) {
      expect(label(notice).includes(name)).toBe(numbers !== null);
      for (const number of numbers ?? []) expect(text(notice, name)).toContain(number);
    }
  }

  const first = wave({ id: "wave-one", stage: "merged", tag: "p/m1/w1", merge, plan: null, points: { fixed: 0, left: 0, open: 2, planOpen: 2 }, tasks: [waveTask("a", "done")] });
  const second = wave({ id: "wave-two", stage: "merged", tag: "p/m1/w2", merge, plan: null, points: { fixed: 0, left: 0, open: 3, planOpen: 5 }, tasks: [waveTask("b", "done")] });
  const ending = pendingNotices([], [first, second]).find((notice) => notice.startsTurn === true)!;
  const [own, other] = ending.key.includes(first.view.id) ? [first, second] : [second, first];
  expect(ending.card.tasks?.map((task) => task.key)).toEqual(own.view.tasks.map((task) => task.key));
  const rowTexts = (ending.card.rows ?? []).flatMap((row) => [row.label, row.text]);
  expect(rowTexts.some((text) => text.includes(other.view.tag) || text.includes(other.view.tasks[0].title))).toBe(false);
});

test("the orchestrator's own question names waves.message and stops needing an answer once a message follows; a coder's question does not", () => {
  const base = [{ kind: "tasks" }, { kind: "stage" }];
  const ask = { kind: "note", by: "orchestrator", taskId: null, text: "Q" };
  const message = { kind: "message", text: "A" };
  const passedOn = { kind: "note", by: "orchestrator", taskId: TASK_ID, text: "Q" };
  const cases: { events: { kind: string }[]; needsAnswer: boolean[]; question: number | undefined }[] = [
    { events: [...base, ask], needsAnswer: [true], question: 2 },
    { events: [...base, ask, message], needsAnswer: [false], question: undefined },
    { events: [...base, ask, message, ask], needsAnswer: [false, true], question: 4 },
    { events: [...base, passedOn, message], needsAnswer: [true], question: undefined },
  ];
  for (const { events, needsAnswer, question } of cases) {
    const notices = pendingNotices([task({ state: "waiting_answer", wave: WAVE_ID })], [wave({}, events)]).filter((notice) => notice.key.includes(":note:"));
    expect(notices.map((notice) => notice.needsAnswer)).toEqual(needsAnswer);
    expect(orchestratorQuestionKey(WAVE_ID, events)).toBe(question === undefined ? undefined : `wave:${WAVE_ID}:note:${question}`);
  }
  const [first] = pendingNotices([], [wave({}, [...base, ask])]);
  expect(first.key).toBe(`wave:${WAVE_ID}:note:2`);
  expect(first.card.rows).toContainEqual({ label: "next", text: "waves.message" });
});

test("a question passed on stops needing an answer once its task is done or its wave final", () => {
  const passedOn = { kind: "note", by: "orchestrator", taskId: TASK_ID, text: "Q" };
  const events = [{ kind: "tasks" }, { kind: "stage" }, passedOn];
  const needsAnswer = (tasks: TaskView[], over: Partial<WaveView>) => pendingNotices(tasks, [wave(over, events)]).filter((notice) => notice.key.includes(":note:")).map((notice) => notice.needsAnswer);
  expect(needsAnswer([task({ state: "waiting_answer", wave: WAVE_ID })], {})).toEqual([true]);
  expect(needsAnswer([task({ state: "done", wave: WAVE_ID })], {})).toEqual([false]);
  expect(needsAnswer([], {})).toEqual([false]);
  expect(needsAnswer([task({ state: "waiting_answer", wave: WAVE_ID })], { stage: "merged" })).toEqual([false]);
});

test("a failed landing needs no answer once its plan landed", () => {
  const failed = { kind: "note", by: "plan_failed", taskId: null, text: "x" };
  const events = [{ kind: "tasks" }, { kind: "stage" }, failed];
  const needsAnswer = (landedPlans: string[]) => pendingNotices([], [wave({ stage: "merged", plan: "r/p" }, events)], { landedPlans }).filter((notice) => notice.key.includes(":note:")).map((notice) => notice.needsAnswer);
  expect(needsAnswer([])).toEqual([true]);
  expect(needsAnswer(["r/p"])).toEqual([false]);
});

test("an unanswered orchestrator question of a merged wave needs no answer", () => {
  const ask = { kind: "note", by: "orchestrator", taskId: null, text: "Q" };
  const notices = pendingNotices([], [wave({ stage: "merged" }, [{ kind: "tasks" }, { kind: "stage" }, ask])]);
  expect(notices.some((notice) => notice.needsAnswer === true)).toBe(false);
});

test("an untold message to an orchestrated wave whose tasks are merged is one notice that wakes the supervisor; elsewhere none", () => {
  const message = { kind: "message", text: "use the new name" };
  const cases: [Partial<WaveView>, { kind: string }[], boolean][] = [
    [{ stage: "reviewing" }, [{ kind: "tasks" }, message], true],
    [{ stage: "merging" }, [{ kind: "tasks" }, message], true],
    [{ stage: "building" }, [{ kind: "tasks" }, message], false],
    [{ stage: "merged" }, [{ kind: "tasks" }, message], false],
    [{ stage: "reviewing" }, [{ kind: "tasks" }, message, { kind: "told", count: 1, contracts: 0 } as { kind: string }], false],
  ];
  for (const [over, events, expected] of cases) {
    const notices = pendingNotices([], [wave({ goal: "g", ...over }, events)]).filter((notice) => notice.key.includes(":message:"));
    expect(notices.length).toBe(expected ? 1 : 0);
    if (!expected) continue;
    expect(notices[0]).toMatchObject({ key: `wave:${WAVE_ID}:message:1`, origin: SESSION, startsTurn: true, needsAnswer: false });
  }
});

test("a contract change makes a notice for a wave declared with tasks, or an orchestrated wave whose tasks are merged when it is untold and replaces a part", () => {
  const replaced = [{ path: "core.md", old: "before", new: "after" }];
  const added = [{ path: "core.md", old: null, new: "added" }];
  const contract = (changes: unknown[], over: Record<string, unknown> = {}) => ({ kind: "contract", name: "core", paths: ["core.md"], changes, done: [], ...over });
  const told = { kind: "told", count: 0, contracts: 1 };
  const orchestrated = { goal: "g", stage: "reviewing" as const };
  const cases: [Partial<WaveView>, { kind: string }[], boolean][] = [
    [orchestrated, [{ kind: "tasks" }, contract(replaced)], true],
    [orchestrated, [{ kind: "tasks" }, contract(added)], false],
    [orchestrated, [{ kind: "tasks" }, contract(replaced, { orchestrator: WAVE_ID })], false],
    [orchestrated, [{ kind: "tasks" }, contract(replaced), told], false],
    [{ goal: "g", stage: "building" }, [{ kind: "tasks" }, contract(replaced)], false],
    [{ stage: "building" }, [{ kind: "tasks" }, contract(replaced, { done: ["record"] })], true],
  ];
  for (const [over, events, expected] of cases) {
    const notices = pendingNotices([], [wave(over, events)]).filter((notice) => notice.key.includes(":contract:"));
    expect(keys(notices)).toEqual(expected ? [`wave:${WAVE_ID}:contract:1`] : []);
  }
  const [notice] = pendingNotices([], [wave(orchestrated, [{ kind: "tasks" }, contract(replaced)])]).filter((each) => each.key.includes(":contract:"));
  expect(notice.card.rows?.find((row) => row.label === "done tasks")?.text).toBe("record");
});

test("a notice wakes the supervisor only when a plan is done, something went wrong or an agent addresses it", () => {
  const merge = { at: "t", from: "a", to: "b", subjects: ["feat: one"] };
  const landedTask = { key: "notify", title: "feat(notify): LANDED-SUBJECT", state: "done", commit: { sha: "abc12345", subject: "feat(notify): LANDED-SUBJECT" } };
  const landingCard = card("plan", "quiet", "plan p landed", { tag: "p", landing: { sha: "abc12345", subject: "feat: p", target: "main" }, specifications: [{ id: "g1", title: "feat: quiet landing", cost: 1.5, tasks: [landedTask] }] });
  const planNote = { kind: "note", by: "plan", taskId: null, text: "plan r/p landed on main at abc123", card: landingCard } as { kind: string };
  const planNotices = pendingNotices([], [wave({ stage: "merged", tag: "p/m1/w1", merge, plan: "r/p" }, [{ kind: "stage" }, planNote])]).filter((notice) => notice.key.includes(":note:"));
  expect(planNotices.map((notice) => notice.card)).toEqual([landingCard]);
  const cardlessPlanNote = { kind: "note", by: "plan", taskId: null, text: "plan r/p landed on main at abc123" } as { kind: string };
  expect(pendingNotices([], [wave({ stage: "merged", tag: "p/m1/w1", merge, plan: "r/p" }, [{ kind: "stage" }, cardlessPlanNote])]).filter((notice) => notice.key.includes(":note:"))).toEqual([]);
  const question = { kind: "note", by: "orchestrator", taskId: null, text: "Which branch?\nmain or dev" } as { kind: string };
  const fixTasks = { kind: "tasks", by: "reviewer", tasks: [{ key: "fix-a", title: "fix: a" }] } as { kind: string };
  const cases: [string, Notice[], boolean, string[]][] = [
    ["a plan wave's milestone-ending merge", pendingNotices([], [wave({ stage: "merged", tag: "p/m1/w1", merge, plan: "r/p" })]), false, []],
    ["a plan note", planNotices, true, ["feat(notify): LANDED-SUBJECT"]],
    ["a plan-less wave's milestone-ending merge", pendingNotices([], [wave({ stage: "merged", tag: "p/m1/w1", merge, plan: null })]), true, []],
    ["a blocked wave", pendingNotices([], [wave({ stage: "blocked", reason: "rejected", attention: true })]), true, []],
    ["an orchestrator question", pendingNotices([], [wave({ goal: "deliver a thing" }, [{ kind: "tasks" }, { kind: "stage" }, question])]), true, ["Which branch?\nmain or dev", "building"]],
    ["a reviewer fix-task notice", pendingNotices([], [wave({}, [{ kind: "tasks" }, fixTasks])]), false, []],
    ["a failing gate proof", pendingNotices([], [], { gates: [proof({ state: "failing", origin: SESSION })] }), true, []],
  ];
  for (const [name, notices, wakes, holds] of cases) {
    expect([name, notices.length]).toEqual([name, 1]);
    const [notice] = notices;
    expect([name, notice.needsAnswer || notice.startsTurn === true]).toEqual([name, wakes]);
    if (!wakes) expect([name, notice.text.includes("\n")]).toEqual([name, false]);
    for (const part of holds) expect(notice.text).toContain(part);
  }
});
