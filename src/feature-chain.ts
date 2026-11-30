/**
 * The views' access to the repository's chain (`chain.ts`) as the human role `user`.
 * - `chain.get` reads every log, `chain.call` runs one of the user's generated tools through `Log.perform`
 * - No view: an agent is never offered them, since they write under the user's name
 */
import { CHAIN_RECORDS, findChain, type Chain, type ChainRecordName } from "./chain.ts";
import { primaryOf, type Params } from "./core-shared.ts";
import { feature, REPO, spec } from "./feature.ts";
import type { Handlers } from "./feature.ts";
import type { Item, Log, SchemaOp } from "./records.ts";
import { FactoryError } from "./util.ts";

const USER_ROLE = "user";

async function chainOf(params: Params, cwd: string | undefined): Promise<Chain> {
  const repo = await primaryOf(params.repo as string, cwd);
  const chain = findChain(repo);
  if (!chain) throw new FactoryError("not_found", `${repo} has no chain store`);
  return chain;
}

/** The log's last seq and its live items, highest priority first (stable, so equal priorities keep add order). */
async function logView(log: Log): Promise<{ seq: number; items: Item[] }> {
  const actions = await log.since(0);
  const seq = actions.at(-1)?.seq ?? 0;
  const priorityField = Object.values(log.record.fields).find((field) => field.kind === "priority");
  const items = await log.state();
  if (!priorityField) return { seq, items };
  const byPriority = (a: Item, b: Item): number => (b[priorityField.name] as number) - (a[priorityField.name] as number);
  return { seq, items: items.toSorted(byPriority) };
}

function parseTool(tool: unknown): { record: ChainRecordName; op: Exclude<SchemaOp, "list"> } {
  const [record, op, ...extra] = String(tool).split("_");
  const isKnownRecord = (CHAIN_RECORDS as readonly string[]).includes(record);
  if (!isKnownRecord || op === undefined || extra.length > 0 || op === "list") throw new FactoryError("invalid", `chain.call: ${String(tool)} is no tool of the user role`);
  return { record: record as ChainRecordName, op: op as Exclude<SchemaOp, "list"> };
}

const HANDLERS: Handlers = {
  "chain.get": async (params, { cwd }) => {
    const chain = await chainOf(params, cwd);
    const views = await Promise.all(CHAIN_RECORDS.map((name) => logView(chain.log(name))));
    const logs = Object.fromEntries(CHAIN_RECORDS.map((name, index) => [name, views[index]]));
    return { repo: chain.repo, store: chain.store, logs };
  },
  "chain.call": async (params, { cwd }) => {
    const { record, op } = parseTool(params.tool);
    const chain = await chainOf(params, cwd);
    const log = chain.log(record);
    const item = await log.perform(USER_ROLE, op, (params.args ?? {}) as Record<string, unknown>, USER_ROLE);
    return { item };
  },
};

export const CHAIN = feature({
  name: "chain",
  actions: {
    "chain.get": spec(
      "The repository's chain as the user sees it: every log's last seq and live items, highest priority first. Answers {repo, store, logs: {idea, point, decision, plan, specification}}",
      { repo: REPO },
      [],
      false,
    ),
    "chain.call": spec(
      "Run one generated tool of the user role (`<record>_<op>`, op add, edit or purge) on the repository's chain. Answers {item}, null after purge; a stale edit is refused with the diff",
      {
        repo: REPO,
        tool: { type: "string", description: "The tool, e.g. idea_add, decision_edit, point_purge" },
        args: { type: "object", description: "The tool's params: id (edit, purge), based_on_seq (edit), field values" },
      },
      ["tool", "args"],
      true,
    ),
  },
  handlers: HANDLERS,
});
