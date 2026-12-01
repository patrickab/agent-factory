/** `tasks.update`, `waves.update`: a declared plan adjusted (`core-plan.ts`). */
import { WAVE_TIERS } from "./settings.ts";
import { decision, waveCard } from "./cards.ts";
import { PLAN_HANDLERS } from "./core-plan.ts";
import { taskCause, waveCause } from "./decisions.ts";
import { feature, ID, spec, WAVE_ID } from "./feature.ts";
import type { Handlers } from "./feature.ts";
import { short } from "./util.ts";
import { TASK_BODY_PROPERTIES } from "./task-shape.ts";
import type { WaveView } from "./waves.ts";

export const PLAN = feature({
  name: "plan",
  actions: {
    "tasks.update": spec(
      "Change a pending task of a wave, named by id or by wave and key: its title, after (keys of the wave, no cycle), model and body fields: request for a text task, change, contracts, facts, tests for a structured one (each given field replaces that field whole). Once it started only its body changes, while its wave is orchestrating or building and it is neither done, cancelled nor merging: its coder is sent the changed parts of its text, old and new. Answers {wave, key, changed, told, request?}: told when a coder was sent the change; request: the task's text as markdown after the change, when its body changed",
      {
        id: { ...ID, description: "The task id or a unique prefix of it, a pending task's too (waves.get shows it); or name it by wave and key" },
        wave: { type: "string", description: "The wave id or a unique prefix of it, with key instead of id" },
        key: { type: "string", description: "The task's key in that wave, with wave instead of id" },
        title: { type: "string" },
        ...TASK_BODY_PROPERTIES,
        after: { type: "array", items: { type: "string" }, description: "Keys of the wave this task waits for" },
        model: { type: "string", enum: [...WAVE_TIERS], description: "The tier its coder runs on, one of the wave's roles.coder" },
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
    ),
    "waves.update": spec(
      "Change a wave's title or its reviewer's instructions (request) before it is merged or cancelled; a review that runs keeps the text it started with. With goal an orchestrated wave returns to its orchestrator, who writes or changes the tasks before the wave reviews; refused once it is reviewing, merging, merged or cancelled (declare a new wave) and for a wave declared with tasks. With goals the goal ids it serves are replaced. With after (while none of its tasks started) it is queued after those waves instead and starts on the target's tip once they are merged. Answers {wave, changed}",
      {
        id: WAVE_ID,
        title: { type: "string" },
        request: { type: "string", description: "The reviewer's instructions for the wave's whole diff" },
        goal: { type: "string", description: "An orchestrated wave's requirements and constraints, whole; the plan's orchestrator takes a turn on what changed" },
        goals: { type: "array", items: { type: "string" }, description: "The ids of the plan file's goals the wave serves instead of those it had ([]: none); a link only, no orchestrator turn, no stage change. Refused for a wave without a plan; an id the plan file lacks is invalid" },
        after: { type: "array", items: { type: "string" }, description: "Tags or ids of the waves it waits for instead of those it had ([]: none); only while none of its tasks has started" },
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
            ...(Array.isArray(params.goals) ? [{ label: "goals", text: (result.wave.goals ?? []).join(", ") || "none" }] : []),
            ...(Array.isArray(params.after) ? [{ label: "after", text: result.wave.after.map(short).join(", ") || "none" }] : []),
          ],
        ),
      (params) => waveCause(params.id),
    ),
  },
  get handlers(): Handlers {
    return PLAN_HANDLERS;
  },
  toolBlurb:
    '"tasks.update" and "waves.update" adjust a declared plan (a pending task: title, after, model, body fields; a started one: body fields); coders report what cost runtime or context with their feedback tool, "waves.get" lists it.',
});
