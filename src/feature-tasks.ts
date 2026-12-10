/** The tasks: start, look at, steer and remove them (`core-tasks.ts`). */
import { TASK_LANES, TASK_ROLES } from "./task-shape.ts";
import { THINKING_LEVELS } from "./waves.ts";
import { plural } from "./agent-view.ts";
import { card, decision, taskCard, taskState, waveCard } from "./cards.ts";
import { TASK_HANDLERS, type PendingCancel, type TaskView } from "./core-tasks.ts";
import { isFinal } from "./state.ts";
import { taskCause } from "./decisions.ts";
import { feature, ID, REPO, spec, TAG, TAG_FILTER } from "./feature.ts";
import { schemaOf, TASK_TIERS, TIERS } from "./settings.ts";
import type { Handlers } from "./feature.ts";
import { short } from "./util.ts";

export const TASKS = feature({
  name: "tasks",
  actions: {
    // The finished ones as a count: a long history must not fill an agent's context.
    "tasks.list": spec({ summary: "List the tasks, all or a repository's", help: ["- repo: only that repository's tasks; tag: only tasks under that tag", "- Answers {tasks: TaskView[]}"].join("\n") }, { repo: { type: "string", description: "Only its tasks" }, tag: TAG_FILTER }, [], false, (_params, result: { tasks: TaskView[] }) => {
      const open = result.tasks.filter((task) => task.state === null || !isFinal(task.state));
      return card("action", "quiet", result.tasks.length === 0 ? "no tasks" : plural(result.tasks.length, "task"), {
        rows: [
          ...open.map((task) => ({ label: short(task.id), text: `${taskState(task)}  ${task.tag}  ${task.title}` })),
          ...(open.length < result.tasks.length ? [{ label: "finished", text: `${result.tasks.length - open.length}, not shown` }] : []),
        ],
      });
    }),
    "tasks.get": spec({ summary: "Show one task", help: ["- Answers the task's TaskView: state, round, the agents (tier, model, thinking) each round ran with, their contexts.get handles (contextHandles), the actions it takes now", "- Refused (not_found) for an unknown or ambiguous id"].join("\n") }, { id: ID }, ["id"], false, (_params, result: TaskView) => taskCard(result, `task ${short(result.id)}`)),
    "tasks.timeline": spec(
      {
        summary: "Read a task's session as entries",
        help: ["- Poll with since = the last answer's next; default 0, from the start", "- Answers {entries, next}", "- Refused when since > 0 and the task has no session file yet"].join("\n"),
      },
      { id: ID, since: { type: "integer", minimum: 0, description: "The cursor an earlier answer returned as next" } },
      ["id"],
      false,
    ),
    "tasks.diff": spec({ summary: "Diff a task's branch against where it branched off its target", help: ["- Answers {diff: the patch, files: {path, added, removed}[]}", "- Refused when the task has not started yet or its branch does not exist"].join("\n") }, { id: ID }, ["id"], false, (_params, result: { files: { path: string; added: number; removed: number }[] }) => {
      if (result.files.length === 0) return card("action", "quiet", "no changes");
      const added = result.files.reduce((sum, file) => sum + file.added, 0);
      const removed = result.files.reduce((sum, file) => sum + file.removed, 0);
      return card("action", "quiet", `${plural(result.files.length, "file")}  +${added} -${removed}`, { rows: result.files.map((file) => ({ label: `+${file.added} -${file.removed}`, text: file.path })) });
    }),
    "tasks.start": spec(
      {
        summary: "Start a task on its own branch, run in a pi-slot",
        help: [
          "- Branches off the branch checked out in the current directory; answers the task's TaskView once its runner is spawned",
          "- title: a conventional commit title (e.g. `feat: ...`); title and request must not be empty",
          `- tier by role: ${TASK_ROLES.map((role) => `${role} ${TASK_TIERS[role].join("|")}`).join("; ")}; default the last of coder's`,
          "  - mini for plain, local edits (a key, a label, a style value, a docs line); small when the change needs judgement",
          "- role: documenter for documentation, prompts, skills and pure writing; coder (default) for code",
          "- lane fast: a reduced prompt, no review, no gates in its rounds; merged on `gates` and `task_gates` (the tests its change reaches), red ones or a conflict go back to it; standard (default)",
          "- overrides: settings over the repository's stored ones, checked against the task settings",
          "- from: ids of ideas or decisions of the repo's brainstorm; tag default: the system user; thinking default: Pi's",
          "- Refused when the target branch is an open wave's branch (give the work to the wave with waves.add), or a tier's model is unavailable",
        ].join("\n"),
      },
      {
        repo: REPO,
        title: { type: "string", description: "A short title of the task" },
        request: { type: "string", description: "The full, self-contained task for the task's agent" },
        overrides: { type: "object", description: "Task settings over the repository's stored ones", properties: schemaOf("task") },
        tag: { ...TAG, description: `${String(TAG.description)}. Default: the system user` },
        role: { type: "string", enum: [...TASK_ROLES], description: "The agent's role; default coder" },
        from: { type: "array", items: { type: "string" }, description: "Brainstorm ids this task comes from" },
        lane: { type: "string", enum: [...TASK_LANES], description: "The task's lane; default standard" },
        tier: {
          type: "string",
          enum: [...TIERS],
          description: "The agent's tier, allowed per role; default the last coder tier",
        },
        thinking: { type: "string", enum: [...THINKING_LEVELS], description: "Default Pi's" },
      },
      ["repo", "title", "request"],
      true,
      (_params, result: TaskView) => taskCard(result, `started task ${short(result.id)}`),
    ),
    "tasks.approve": spec({ summary: "Merge a task waiting for approve", help: ["- Answers the task's TaskView once its runner is merging", "- Refused unless the task is waiting_approve and not interrupted, or when its wave has left building; busy while its runner is still ending"].join("\n") }, { id: ID }, ["id"], true, (_params, result: TaskView) => taskCard(result, `approved task ${short(result.id)}`)),
    "tasks.retry": spec(
      {
        summary: "Run another round of a blocked, cancelled or interrupted task",
        help: ["- Answers the task's TaskView", "- Refused in any other state, or when its wave has left building; busy while its runner is still ending"].join("\n"),
      },
      { id: ID },
      ["id"],
      true,
      (_params, result: TaskView) => decision(taskCard(result, ""), `retried task ${short(result.id)}`),
      (params) => taskCause(params.id),
    ),
    "tasks.cancel": spec(
      {
        summary: "Stop a task",
        help: [
          "- Answers the task's TaskView",
          "- A wave's pending task (its declared id; waves.get shows it): dropped, it counts as cancelled; the tasks whose after names it lose that key, the wave runner poked. Answers `{wave, key}`",
          "- Refused when the task is in a final state already; a pending task also when its wave is merged or cancelled, or it started meanwhile (cancel it by its task id once it runs)",
        ].join("\n"),
      },
      { id: ID },
      ["id"],
      true,
      (_params, result: TaskView | PendingCancel) =>
        "key" in result ? decision(waveCard(result.wave, ""), `cancelled task ${result.key} of wave ${result.wave.tag}`) : decision(taskCard(result, ""), `cancelled task ${short(result.id)}`),
      (params) => taskCause(params.id),
    ),
    "tasks.remove": spec(
      {
        summary: "Delete a task's branch and record",
        help: [
          "- Without force, refuses when it would drop commits its target lacks or uncommitted changes",
          "- Answers {removed: the task id, dropped: what force dropped, or null}",
          "- Refused while it runs (cancel first), waits for an answer, or is done in a wave not yet merged or cancelled (waves.remove removes it with its wave)",
        ].join("\n"),
      },
      { id: ID, force: { type: "boolean", description: "Also drop commits its target branch lacks and uncommitted changes" } },
      ["id"],
      true,
      (_params, result: { removed: string; dropped: string | null }) =>
        card("action", "quiet", `removed task ${short(result.removed)}`, { id: short(result.removed), rows: result.dropped ? [{ label: "dropped", text: result.dropped }] : [] }),
    ),
    "tasks.message": spec(
      {
        summary: "Send a task a message",
        help: [
          "- A resting task runs new rounds with it; a done task outside a wave too, merged as a new commit",
          "- A task in waiting_answer gets it as the answer to its question (same round); a running coder gets it as a follow-up",
          "- Answers the task's TaskView",
          "- Refused before the task started, while it merges, when it is done in a wave (more work is waves.add), or when its wave has left building (but an answer to its question)",
        ].join("\n"),
      },
      { id: ID, text: { type: "string", description: "The message, not empty" } },
      ["id", "text"],
      true,
      // A decision only when it answers a question or a block: `actionView` makes it one with the key it answers.
      (params, result: TaskView) => ({ ...decision(taskCard(result, ""), `sent to task ${short(result.id)}`, String(params.text ?? "")), kind: "action" }),
      (params) => taskCause(params.id, true),
    ),
  },
  get handlers(): Handlers {
    return TASK_HANDLERS;
  },
});
