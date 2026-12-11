/** The contracts namespace: `contracts.apply`, parts of a contract changed and the waves listing it told (`contracts.ts`). */
import { action, namespace } from "./action.ts";
import { changeRow, decision } from "../views/cards.ts";
import { card } from "../base/card.ts";
import { applyContract } from "../wave/contracts.ts";
import { contractCause } from "../notify/decisions.ts";
import { plural } from "../base/util.ts";

const keysOf = (tasks: readonly { tag: string; key: string }[]) => tasks.map((task) => `${task.tag}:${task.key}`).join(", ");

export const CONTRACTS = namespace({
  name: "contracts",
  actions: {
    "contracts.apply": action({
      summary: "Change one fact of a contract and tell the waves that list it",
      help: [
        "- `op`: one memory-store op `{op: add|update|retire|write_doc, path, ...}`; `path` is the fact's path inside the contract; a one-document contract takes only write_doc, path omitted",
        "- Told: every open wave of the plan listing the contract",
        "  - Orchestrated wave: its orchestrator gets the change at its next turn (a building wave is poked); coders are not told directly",
        "  - Wave declared with tasks: running tasks get a follow-up, other started ones keep it for their next turn, pending ones read it at launch, done ones are reported",
        "- Answers `{plan, name, changed, changes, notified, kept, done, orchestrators: {wave, tag}[]}`; nothing changed: empty lists; a change that only adds reports no done task",
        "- A contract the plan does not hold is created: write_doc makes the one document, any other op a directory of facts",
        "- Refused: an op other than write_doc on a one-document contract; an invalid op or path",
      ].join("\n"),
      params: {
        plan: { type: "string", description: "The memory-store that holds the contract (the plan)" },
        name: { type: "string", description: "run/contract/<name>/ or run/contract/<name>.md" },
        op: {
          type: "object",
          description: "One memory-store op on the contract",
        },
      },
      required: ["plan", "name", "op"],
      mutates: true,
      run: (params, { origin }) => applyContract(params.plan, params.name, params.op, origin === undefined ? {} : { by: origin }),
      view: (result, params) => {
        const { op } = params;
        const body = [op.text, op.content, op.body].find((value): value is string => typeof value === "string");
        const title = result.changes.length === 0 ? `contract ${result.name}: nothing changed` : `contract ${result.name}: ${plural(result.changes.length, "part")} changed`;
        return decision(card("contract", "quiet", ""), title, body, [
          ...(typeof op.op === "string" ? [{ label: op.op, text: typeof op.path === "string" ? op.path : result.name }] : []),
          ...result.changes.map(changeRow),
          ...(result.notified.length > 0 ? [{ label: "told", text: keysOf(result.notified) }] : []),
          ...(result.kept.length > 0 ? [{ label: "next turn", text: keysOf(result.kept) }] : []),
          ...(result.done.length > 0 ? [{ label: "done, may need a follow-up task", text: keysOf(result.done) }] : []),
          ...(result.orchestrators.length > 0 ? [{ label: "orchestrators", text: result.orchestrators.map((wave) => wave.tag).join(", ") }] : []),
        ]);
      },
      decides: (params) => contractCause(params.plan, params.name),
    }),
  },
});
