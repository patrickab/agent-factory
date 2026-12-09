/** `tasks.update`, `waves.update`: a declared plan adjusted (`core-plan.ts`). */
import { WAVE_TIERS } from "./settings.ts";
import { decision, waveCard } from "./cards.ts";
import { PLAN_HANDLERS } from "./core-plan.ts";
import { taskCause, waveCause } from "./decisions.ts";
import { feature, ID, repair, spec, WAVE_ID } from "./feature.ts";
import type { Handlers } from "./feature.ts";
import { short } from "./util.ts";
import { TASK_BODY_PROPERTIES } from "./task-shape.ts";
import type { WaveView } from "./waves.ts";

export const PLAN = feature({
  name: "plan",
  actions: {
    "tasks.update": repair(spec(
      {
        summary: "Change a task of a wave: a pending one's title, after, model or body, a started one's body",
        help: [
          "- Name the task by `id` (a pending task's declared id too; waves.get shows it) or by `wave` and `key`, exactly one way",
          "- Give at least one of title, after, model or a body field; each given field replaces that field whole",
          "- Body: `request` for a text task; `change`, `contracts`, `facts`, `tests` for a structured one; a field of the other kind is invalid",
          "- `after`: keys of the same wave; a cycle is invalid. `model`: a tier, checked against the wave's overrides",
          "- Pending task: one `update` event, the wave runner poked (a new `after` may let it start)",
          "- Started task: only body fields, while its wave is orchestrating or building and the task is not done, cancelled or merging; its coder is sent the changed parts of its text, old and new. The orchestrator is not told",
          "- Answers `{wave, key, changed, told, request?}`: `told` when a coder was sent the change; `request` is the task's markdown after the change, when its body changed",
          "- Refused: the wave is merged or cancelled; the task was dropped; title, after or model of a started task (add a task with waves.add); a task of no wave (use tasks.message); a started task in another wave stage or task state",
        ].join("\n"),
      },
      {
        id: { ...ID, description: "The task, pending ones too; or name it by wave and key" },
        wave: { type: "string", description: "With key, instead of id" },
        key: { type: "string", description: "A task's key in its wave" },
        title: { type: "string" },
        ...TASK_BODY_PROPERTIES,
        after: { type: "array", items: { type: "string" }, description: "Keys of the same wave" },
        model: { type: "string", enum: [...WAVE_TIERS], description: "The tier a task's coder runs on" },
      },
      [],
      true,
      (params, result: { wave: WaveView; key: string; changed: boolean; told: boolean; request?: string }) => {
        if (!result.changed) return decision(waveCard(result.wave, ""), `task ${result.key}: nothing changed`, undefined, []);
        const rows = [
          ...(typeof params.title === "string" ? [{ label: "title", text: params.title }] : []),
          ...(Array.isArray(params.after) ? [{ label: "after", text: params.after.join(", ") || "none" }] : []),
          ...(typeof params.model === "string" ? [{ label: "model", text: params.model }] : []),
          ...(result.told ? [{ label: "coder", text: "told the changed parts" }] : []),
        ];
        return decision(waveCard(result.wave, ""), `updated task ${result.key} of wave ${result.wave.tag}`, result.request, rows);
      },
      (params) => (params.id === undefined ? waveCause(params.wave) : taskCause(params.id)),
    )),
    "waves.update": spec(
      {
        summary: "Change a wave's title, reviewer request, goal, specifications or the waves it waits for",
        help: [
          "- Give at least one of title, request, goal, specifications, after; all go into one `update` event, only the fields that differ",
          "- `request`: an extra instruction for the wave's reviewer beside its goal; a review that already runs keeps the text it started with",
          "- `goal`: whole new requirements of an orchestrated wave; a started wave returns to `orchestrating` and its orchestrator writes or changes the tasks; coders learn of it only through the orchestrator",
          "- `specifications`: replaces the ids of the plan's specifications the wave serves (`[]`: none); a link only, no turn, no stage change",
          "- `after`: replaces the waves it waits for (`[]`: none); it then starts on the target's tip once they are merged",
          "- A changed goal or order pokes the runner; title, request and specifications poke nothing",
          "- Answers `{wave, changed}`",
          "- Refused: the wave is merged or cancelled; goal for a wave declared with tasks (no orchestrator) or one reviewing, merging, merged or cancelled (declare a new wave); specifications for a wave without a plan or ids the plan lacks; after once a task started",
        ].join("\n"),
      },
      {
        id: WAVE_ID,
        title: { type: "string" },
        request: { type: "string", description: "An extra instruction for the wave's reviewer beside its goal" },
        goal: { type: "string", description: "The new goal, whole" },
        specifications: { type: "array", items: { type: "string" }, description: "Replace the specification ids; []: none" },
        after: { type: "array", items: { type: "string" }, description: "Tags or ids of waves, replacing the old; []: none" },
      },
      ["id"],
      true,
      (params, result: { wave: WaveView; changed: boolean }) =>
        decision(
          waveCard(result.wave, ""),
          result.changed ? `updated wave ${result.wave.tag}` : `wave ${result.wave.tag}: nothing changed`,
          typeof params.request === "string" ? params.request : undefined,
          [
            ...(typeof params.title === "string" ? [{ label: "title", text: params.title }] : []),
            ...(typeof params.goal === "string" ? [{ label: "goal", text: "changed: the orchestrator takes a turn" }] : []),
            ...(Array.isArray(params.specifications) ? [{ label: "specifications", text: (result.wave.specifications ?? []).join(", ") || "none" }] : []),
            ...(Array.isArray(params.after) ? [{ label: "after", text: result.wave.after.map(short).join(", ") || "none" }] : []),
          ],
        ),
      (params) => waveCause(params.id),
    ),
  },
  get handlers(): Handlers {
    return PLAN_HANDLERS;
  },
});
