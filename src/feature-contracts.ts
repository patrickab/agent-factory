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
      "Change one fact of a contract (one memory-store op) and tell every wave listing it: an orchestrated wave's orchestrator is told and passes it on; a wave declared with tasks has its tasks told: running ones get a follow-up, others keep it for their next turn (waiting_answer: with its answer), pending ones nothing; done ones are answered and reported. Answers {store, name, changed, changes, notified, kept, done, orchestrators: {wave, tag}[]}; a change that only adds reports no done task",
      {
        store: { type: "string", description: "The memory-store of the contract (the waves' plan)" },
        name: { type: "string", description: "The contract's name (run/contract/<name>/ or run/contract/<name>.md)" },
        op: {
          type: "object",
          description: "One memory-store op: {op: add|update|retire|write_doc, path: the fact's path inside the contract, ...} (a one-document contract: write_doc, path omitted)",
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
  toolBlurb: '"contracts.apply" changes one fact of a contract the waves list: the orchestrator of an orchestrated wave is told, a wave declared with tasks has its tasks told.',
});
