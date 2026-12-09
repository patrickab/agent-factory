/** `contracts.apply`: parts of a contract changed, the waves listing it told (`core-contracts.ts`). */
import { card, changeRow, decision } from "./cards.ts";
import type { ContractChange } from "./contracts.ts";
import { plural } from "./agent-view.ts";
import { CONTRACT_HANDLERS } from "./core-contracts.ts";
import { contractCause } from "./decisions.ts";
import { feature, spec } from "./feature.ts";
import type { Handlers } from "./feature.ts";

type ContractTask = { wave: string; tag: string; key: string; task: string };

export const CONTRACTS = feature({
  name: "contracts",
  actions: {
    "contracts.apply": spec(
      {
        summary: "Change one fact of a contract and tell the waves that list it",
        help: [
          "- `op`: one memory-store op `{op: add|update|retire|write_doc, path, ...}`; `path` is the fact's path inside the contract; a one-document contract takes only write_doc, path omitted",
          "- Told: every open wave of the plan listing the contract",
          "  - Orchestrated wave: its orchestrator gets the change at its next turn (a building wave is poked); coders are not told directly",
          "  - Wave declared with tasks: running tasks get a follow-up, other started ones keep it for their next turn, pending ones read it at launch, done ones are reported",
          "- Answers `{store, name, changed, changes, notified, kept, done, orchestrators: {wave, tag}[]}`; nothing changed: empty lists; a change that only adds reports no done task",
          "- A contract the store does not hold is created: write_doc makes the one document, any other op a directory of facts",
          "- Refused: an op other than write_doc on a one-document contract; an invalid op or path",
        ].join("\n"),
      },
      {
        store: { type: "string", description: "The memory-store that holds the contract (the plan)" },
        name: { type: "string", description: "run/contract/<name>/ or run/contract/<name>.md" },
        op: {
          type: "object",
          description: "One memory-store op on the contract",
        },
      },
      ["store", "name", "op"],
      true,
      (params, result: { name: string; changes: ContractChange[]; notified: ContractTask[]; kept: ContractTask[]; done: ContractTask[]; orchestrators: { wave: string; tag: string }[] }) => {
        const keys = (tasks: ContractTask[]) => tasks.map((task) => `${task.tag}:${task.key}`).join(", ");
        const op = (params.op ?? {}) as Record<string, unknown>;
        const body = [op.text, op.content, op.body].find((value): value is string => typeof value === "string");
        const title = result.changes.length === 0 ? `contract ${result.name}: nothing changed` : `contract ${result.name}: ${plural(result.changes.length, "part")} changed`;
        return decision(card("contract", "quiet", ""), title, body, [
          ...(typeof op.op === "string" ? [{ label: op.op, text: typeof op.path === "string" ? op.path : result.name }] : []),
          ...result.changes.map(changeRow),
          ...(result.notified.length > 0 ? [{ label: "told", text: keys(result.notified) }] : []),
          ...(result.kept.length > 0 ? [{ label: "next turn", text: keys(result.kept) }] : []),
          ...(result.done.length > 0 ? [{ label: "done, may need a follow-up task", text: keys(result.done) }] : []),
          ...(result.orchestrators.length > 0 ? [{ label: "orchestrators", text: result.orchestrators.map((wave) => wave.tag).join(", ") }] : []),
        ]);
      },
      (params) => contractCause(params.store, params.name),
    ),
  },
  get handlers(): Handlers {
    return CONTRACT_HANDLERS;
  },
});
