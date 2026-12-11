/**
 * The one home of every role's initial context: the ordered parts of its system prompt and of its first message.
 * - A launcher gathers inputs (data, or a section body rendered from data) and calls `compose`; the order of the parts
 *   and their headings live in the role table (`ROLES`, `agent-roles.ts`)
 * - The map inputs come from `context-map.ts`; the launcher records the parts through `agent-contexts.ts`
 * - Imports only `node:`, plain modules and packages: the scout runner and the coder's Pi load it
 */
import { existsSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import * as prompts from "./prompts.ts";
import { ROLES, type ContextRole, type RoleRow } from "./agent-roles.ts";
import { contextPart, type ContextPartRecord } from "./agent-contexts.ts";
import type { TaskLane } from "../answers.ts";

/** The named inputs a launcher supplies. */
export type ContextInput =
  | "rolePrompt"
  | "contracts"
  | "request"
  | "header"
  | "planDocument"
  | "earlierContracts"
  | "ownContracts"
  | "goal"
  | "specifications"
  | "why"
  | "goalBefore"
  | "tasks"
  | "running"
  | "scouts"
  | "instruction"
  | "planContracts"
  | "followUps"
  | "gates"
  | "flaky"
  | "moduleMap"
  | "overviews"
  | "rootPage"
  | "pages"
  | "paths"
  | "concern"
  | "questions"
  | "budget";

export type ContextPart =
  | string
  | { file: readonly string[]; heading?: string; otherwise?: ContextPart }
  | { input: ContextInput; heading?: string };

export type ContextInputs = { root: string; lane?: TaskLane } & Partial<Record<ContextInput, string>>;

const withHeading = (heading: string | undefined, body: string): string => (heading === undefined ? body : `${heading}\n\n${body}`);

const PROMPTS_SOURCE = "src/agents/prompts.ts";

/** The export name of the fragment `text` in src/agents/prompts.ts. */
function fragmentName(text: string): string {
  const entry = Object.entries(prompts).find(([, value]) => value === text);
  if (entry === undefined) throw new Error(`Context fragment is no string export of ${PROMPTS_SOURCE}: ${text.slice(0, 60)}`);
  return entry[0];
}

/** A part's record, null when omitted. */
function renderPart(part: ContextPart, inputs: ContextInputs, stable: boolean): ContextPartRecord | null {
  if (typeof part === "string") return part === "" ? null : contextPart(fragmentName(part), PROMPTS_SOURCE, stable, part);
  if ("input" in part) {
    const value = inputs[part.input] ?? "";
    if (value === "") return null;
    const text = withHeading(part.heading, value);
    return contextPart(part.input, "input", stable, text);
  }
  const path = part.file.map((name) => join(inputs.root, name)).find((candidate) => existsSync(candidate));
  if (path === undefined) return part.otherwise === undefined ? null : renderPart(part.otherwise, inputs, stable);
  const heading = part.heading?.replace("{file}", basename(path));
  return contextPart(basename(path), path, stable, withHeading(heading, readFileSync(path, "utf8").trim()));
}

function renderParts(parts: readonly ContextPart[], inputs: ContextInputs, stable: boolean): ContextPartRecord[] {
  const records = parts.map((part) => renderPart(part, inputs, stable));
  return records.filter((record) => record !== null && record.text !== "") as ContextPartRecord[];
}

const joinTexts = (parts: readonly ContextPartRecord[]): string => parts.map((part) => part.text).join("\n\n");

/** The `role`'s system prompt and first message from `inputs`, and their parts. */
export async function compose(role: ContextRole, inputs: ContextInputs): Promise<{ system: string; first: string; parts: ContextPartRecord[] }> {
  const row = (Object.values(ROLES) as RoleRow[]).find((each) => Object.hasOwn(each.firstMessages, role)) as RoleRow;
  const isFastLane = inputs.lane === "fast";
  const system = isFastLane ? row.fastSystem : row.system;
  if (system === undefined) throw new Error(`Role ${role} has no fast lane`);
  const systemParts = renderParts(system, inputs, true);
  const firstParts = renderParts(row.firstMessages[role]!, inputs, false);
  return { system: joinTexts(systemParts), first: joinTexts(firstParts), parts: [...systemParts, ...firstParts] };
}

