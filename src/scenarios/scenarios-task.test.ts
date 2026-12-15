/** A task end to end (`scenario-kit.ts`): real git, runners and `pi`; the model scripted. Outcome only. */
import { expect } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { COMMIT_MESSAGE_PROMPT } from "../task/commitmsg.ts";
import { bash, events, scenario, write, writesNamed, type Script } from "./scenario-kit.ts";

scenario(
  "S1 a task: the coder writes, the target fast-forwards to one commit",
  () => [write("b.txt", "b\n")],
  async (c) => {
    const before = c.git("rev-parse", "main");
    const task = await c.act("tasks.start", { title: "feat: add b", request: "add b.txt" });
    const waited = await c.act("tasks.wait", { ids: [task.id], timeoutMs: 30_000 });
    expect(waited.timedOut).toBe(false);
    const done = await c.act("tasks.get", { id: task.id });
    expect(done.state).toBe("done");
    expect(c.git("rev-parse", "main~1")).toBe(before);
    expect(c.git("show", "main:b.txt")).toBe("b");
    expect(c.calls.map((call) => call.role)).toEqual(["coder"]);
    expect(done.usage.cost).toBeGreaterThan(0);
  },
);

const GATE_NEEDS_C = 'gates:\n  - [sh, -c, "test -f c.txt || { echo NEED-C; exit 1; }"]\n';

scenario(
  "S2 a failing gate goes back to the coder; out of rounds the task blocks, a retry gets a fresh budget",
  (() => {
    let n = 0;
    return ({ role }) => (role === "coder" ? [write(++n < 3 ? "b.txt" : "c.txt", `${n}\n`)] : undefined);
  })(),
  async (c) => {
    const task = await c.act("tasks.start", { title: "feat: add c", request: "add c.txt", overrides: { maxRounds: 2 } });
    await c.act("tasks.wait", { ids: [task.id], timeoutMs: 30_000 });
    const blocked = await c.act("tasks.get", { id: task.id });
    expect([blocked.state, blocked.reason]).toEqual(["blocked", "max_rounds: gates"]);
    expect(c.calls[1].prompt).toContain("NEED-C");
    await c.until(() => c.notices.length > 0);
    expect(events(c.notices)).toEqual([`task:${task.id}:blocked`]);
    await c.act("tasks.retry", { id: task.id });
    await c.act("tasks.wait", { ids: [task.id], timeoutMs: 30_000 });
    expect((await c.act("tasks.get", { id: task.id })).state).toBe("done");
    expect(c.git("show", "main:c.txt")).toBe("3");
  },
  { factory: GATE_NEEDS_C },
);

scenario(
  "S7 a coder's question: waiting_answer, one notice to the origin, the answer continues the same round",
  ({ prompt }) => (prompt.includes("ANSWER-B") ? [write("b.txt", "b\n")] : [{ name: "factory_ask_supervisor", args: { question: "which file?" } }]),
  async (c) => {
    const task = await c.act("tasks.start", { title: "feat: add b", request: "add a file" });
    const waited = await c.act("tasks.wait", { ids: [task.id], timeoutMs: 30_000 });
    expect(waited.attention).toEqual([task.id]);
    const asking = await c.act("tasks.get", { id: task.id });
    expect([asking.state, asking.question]).toEqual(["waiting_answer", "which file?"]);
    await c.until(() => c.notices.length > 0);
    await c.act("tasks.message", { id: task.id, text: "ANSWER-B" });
    await c.act("tasks.wait", { ids: [task.id], timeoutMs: 30_000 });
    const done = await c.act("tasks.get", { id: task.id });
    expect([done.state, done.round]).toEqual(["done", 1]);
    expect(events(c.notices)).toEqual([`task:${task.id}:waiting_answer`]);
  },
);

scenario(
  "S8 a message to a done task outside a wave: a new run on the target's tip merges again, the view sums both runs",
  ({ prompt }) => (prompt.includes(COMMIT_MESSAGE_PROMPT) ? "feat: add c\n\n- c.txt" : [write(prompt.includes("FOLLOW-C") ? "c.txt" : "b.txt", "x\n")]),
  async (c) => {
    const task = await c.act("tasks.start", { title: "feat: add b", request: "add b.txt" });
    await c.act("tasks.wait", { ids: [task.id], timeoutMs: 30_000 });
    const first = await c.act("tasks.get", { id: task.id });
    expect([first.state, first.actions.includes("tasks.message")]).toEqual(["done", true]);
    // The target moves on: the follow-up starts from the target's tip.
    writeFileSync(join(c.repo, "d.txt"), "d\n");
    c.git("add", "d.txt");
    c.git("commit", "--quiet", "-m", "chore: add d");
    await c.act("tasks.message", { id: task.id, text: "FOLLOW-C" });
    await c.act("tasks.wait", { ids: [task.id], timeoutMs: 30_000 });
    const done = await c.act("tasks.get", { id: task.id });
    expect([done.state, done.round]).toEqual(["done", 2]);
    expect(c.git("log", "--format=%s", "main")).toBe("feat: add c\nchore: add d\nfeat: add b\ninit");
    expect(done.usage.cost).toBeGreaterThan(first.usage.cost);
  },
);

/** Holds every coder's first reply until `count` coders asked: their tasks finish together. */
function together(count: number, script: Script): Script {
  const allAsked = Promise.withResolvers<void>();
  let asked = 0;
  return async (call) => {
    if (++asked === count) allAsked.resolve();
    await allAsked.promise;
    return script(call);
  };
}

/** A gate that notes the text files of the tree it runs on, one line per run. */
const GATE_NOTES_TREE = `gates:\n  - [sh, -c, 'echo *.txt >> "$HOME/gated"']\n`;

scenario(
  "S16 two fast-lane tasks finishing together merge one after the other, the second gated on the first's tree",
  together(2, writesNamed),
  async (c) => {
    const before = c.git("rev-parse", "main");
    const tasks = await Promise.all(["b.txt", "c.txt"].map((path) => c.act("tasks.start", { title: `feat: add ${path}`, request: `WRITE ${path}` })));
    const waited = await c.wait({ ids: tasks.map((task) => task.id) });
    expect([waited.timedOut, waited.attention]).toEqual([false, []]);
    expect(c.git("rev-parse", "main~2")).toBe(before);
    const gatedTrees = readFileSync(join(c.dir, "gated"), "utf8").trim().split("\n");
    expect([gatedTrees.length, gatedTrees.at(-1)]).toEqual([2, "a.txt b.txt c.txt"]);
  },
  { factory: GATE_NOTES_TREE },
);

scenario(
  "S17 a fast-lane task whose merge gate is red goes back to its coder; the target gets only the green change",
  (() => {
    let n = 0;
    return ({ role }) => (role === "coder" ? [write(++n < 2 ? "b.txt" : "c.txt", `${n}\n`)] : undefined);
  })(),
  async (c) => {
    const before = c.git("rev-parse", "main");
    const task = await c.act("tasks.start", { title: "feat: add c", request: "add c.txt" });
    await c.wait({ ids: [task.id] });
    const done = await c.act("tasks.get", { id: task.id });
    expect([done.state, done.round]).toEqual(["done", 2]);
    expect(c.calls[1].prompt).toContain("NEED-C");
    expect(c.git("rev-parse", "main~1")).toBe(before);
    expect(c.git("show", "main:c.txt")).toBe("2");
  },
  { factory: GATE_NEEDS_C },
);

/** Opened once the target changed `a.txt` after the fast-lane task branched. */
const targetChangedA = Promise.withResolvers<void>();

scenario(
  "S18 a fast-lane task conflicting with the target goes back to its coder, whose resolution merges",
  async ({ prompt }) => {
    const target = prompt.match(/git rebase (refs\/heads\/\S+)`/)?.[1];
    if (target !== undefined) return [bash(`git rebase ${target}; printf 'resolved\\n' > a.txt; git add a.txt; GIT_EDITOR=true git rebase --continue`)];
    await targetChangedA.promise;
    return [write("a.txt", "x\n")];
  },
  async (c) => {
    const task = await c.act("tasks.start", { title: "feat: a is x", request: "change a.txt" });
    writeFileSync(join(c.repo, "a.txt"), "main\n");
    c.git("commit", "--quiet", "-am", "main's a");
    targetChangedA.resolve();
    await c.wait({ ids: [task.id] });
    const done = await c.act("tasks.get", { id: task.id });
    expect([done.state, done.round]).toEqual(["done", 2]);
    expect(c.git("show", "main:a.txt")).toBe("resolved");
    expect(c.git("show", "main~1:a.txt")).toBe("main");
  },
);

/** A coder writes `b.txt` with the text its request names (`B=<text>`); a commit message request gets the request's subject. */
const writesB: Script = ({ prompt }) => {
  if (prompt.includes(COMMIT_MESSAGE_PROMPT)) return "feat: b";
  const text = prompt.match(/B=(\S+)/)?.[1];
  return text === undefined ? undefined : [write("b.txt", `${text}\n`)];
};

scenario(
  "S19 a landing renders the module map into its own commit; a landing that leaves the map unchanged changes no page",
  writesB,
  async (c) => {
    const before = c.git("rev-parse", "main");
    const first = await c.act("tasks.start", { title: "feat: add b", request: "B=first" });
    await c.wait({ ids: [first.id] });
    expect((await c.act("tasks.get", { id: first.id })).state).toBe("done");
    expect([c.git("rev-parse", "main~1"), c.git("log", "-1", "--format=%s", "main"), c.git("show", "main:b.txt")]).toEqual([before, "feat: add b", "first"]);
    const landedPaths = c.git("diff-tree", "--no-commit-id", "--name-only", "-r", "main").split("\n");
    expect(landedPaths).toContain(".docs/module-map.md");
    expect(landedPaths.filter((path) => path !== ".docs/module-map.md" && !path.startsWith(".docs/map/"))).toEqual(["b.txt"]);

    // Another content of b.txt, no note and no header comment: the map stays as rendered.
    const rendered = c.git("rev-parse", "main");
    const second = await c.act("tasks.start", { title: "feat: change b", request: "B=second" });
    await c.wait({ ids: [second.id] });
    expect((await c.act("tasks.get", { id: second.id })).state).toBe("done");
    expect([c.git("rev-parse", "main~1"), c.git("show", "main:b.txt")]).toEqual([rendered, "second"]);
    expect(c.git("diff-tree", "--no-commit-id", "--name-only", "-r", "main")).toBe("b.txt");
  },
  { renderMap: true },
);
