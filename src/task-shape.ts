/**
 * The body of a wave's task: one text, or the fields `change`, `contracts`, `facts`, `tests`. No I/O.
 *
 * - Provides the types, `TEST_KINDS` (the one home of the test kinds) and `checkTaskBody`, the one validator of a body
 * - Provides `testFiles`, the one reader of the test files a task names
 * - Provides `taskMarkdown`, the only code that turns a stored body into text
 * - Provides `TASK_BODY_PROPERTIES`, the JSON-schema properties every writer of a task shares
 */
import { FactoryError, isRecord } from "./util.ts";

export const TEST_KINDS = ["acceptance", "lasting"] as const;
export type TestKind = (typeof TEST_KINDS)[number];
/** Which system prompt a task's agent starts with; absent: coder. */
export const TASK_ROLES = ["coder", "documenter"] as const;
export type TaskRole = (typeof TASK_ROLES)[number];
export const TASK_LANES = ["standard", "fast"] as const;
export type TaskLane = (typeof TASK_LANES)[number];
/** One test the task asks for. */
export type TaskTest = { file: string; kind: TestKind; proves: string };
/** What the task builds against: a contract of the plan, or one fact of it. */
export type ContractRef = { name: string; fact?: string };
/** A task as one text: the supervisor's, the reviewer's fix, the factory's own (conflict, minors). */
export type TextBody = { request: string };
/** A task as fields, as stored: every list present. */
export type StructuredBody = {
  change: string;
  contracts: ContractRef[];
  facts: string[];
  tests: TaskTest[];
};
export type TaskBody = TextBody | StructuredBody;

/** The repository paths of the test files `task` names under `kinds`, each once; none for a text task. */
export function testFiles(task: TaskBody, kinds: readonly TestKind[] = TEST_KINDS): string[] {
  if (!("change" in task)) return [];
  const files = task.tests.filter((test) => kinds.includes(test.kind)).map((test) => test.file);
  return [...new Set(files)];
}

const STRUCTURED_ONLY_FIELDS = ["contracts", "facts", "tests"] as const;

function invalid(message: string): FactoryError {
  return new FactoryError("invalid", message);
}

function nonEmptyString(value: unknown, where: string): string {
  if (typeof value !== "string" || value === "") throw invalid(`${where} must be a non-empty string`);
  return value;
}

function optionalList(value: unknown, where: string): unknown[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw invalid(`${where} must be an array`);
  return value;
}

function checkContractRef(value: unknown, where: string): ContractRef {
  if (!isRecord(value)) throw invalid(`${where} must be an object {name, fact?}`);
  const name = nonEmptyString(value.name, `${where}.name`);
  if (value.fact === undefined) return { name };
  return { name, fact: nonEmptyString(value.fact, `${where}.fact`) };
}

function checkTests(value: unknown, where: string): TaskTest[] {
  if (!Array.isArray(value)) throw invalid(`${where} must be an array of {file, kind, proves}`);
  return value.map((test, index) => {
    const at = `${where}[${index}]`;
    if (!isRecord(test)) throw invalid(`${at} must be an object {file, kind, proves}`);
    const kind = test.kind as TestKind;
    if (!TEST_KINDS.includes(kind)) throw invalid(`${at}.kind must be one of ${TEST_KINDS.join(", ")}`);
    return { file: nonEmptyString(test.file, `${at}.file`), kind, proves: nonEmptyString(test.proves, `${at}.proves`) };
  });
}

/** The body of `raw` checked and normalised; `where` starts every error (e.g. "tasks[0]"). */
export function checkTaskBody(raw: Record<string, unknown>, where: string): TaskBody {
  if (raw.change === undefined) {
    const request = nonEmptyString(raw.request, `${where}.request`);
    const structuredField = STRUCTURED_ONLY_FIELDS.find((field) => raw[field] !== undefined);
    if (structuredField) {
      throw invalid(`${where}.${structuredField} must be absent in a task with request: a task with tests is written with change and tests`);
    }
    return { request };
  }
  if (raw.request !== undefined) throw invalid(`${where} must have either request or change, not both`);
  const change = nonEmptyString(raw.change, `${where}.change`);
  if (raw.tests === undefined) throw invalid(`${where}.tests is required with change ([]: no test)`);
  const contracts = optionalList(raw.contracts, `${where}.contracts`).map((ref, index) =>
    checkContractRef(ref, `${where}.contracts[${index}]`),
  );
  const facts = optionalList(raw.facts, `${where}.facts`).map((path, index) => nonEmptyString(path, `${where}.facts[${index}]`));
  const tests = checkTests(raw.tests, `${where}.tests`);
  return { change, contracts, facts, tests };
}

function section(heading: string, lines: string[]): string[] {
  return lines.length === 0 ? [] : [`### ${heading}\n${lines.join("\n")}`];
}

function testLines(tests: TaskTest[]): string[] {
  const lines = tests.map((test) => `- ${test.kind} \`${test.file}\`: ${test.proves}`);
  return lines.length === 0 ? ["none"] : lines;
}

/** The task's text as markdown: what its coder, its reviewer and every view read. */
export function taskMarkdown(task: TaskBody & { files?: readonly string[] }): string {
  if (!("change" in task)) return task.request;
  const contractLines = task.contracts.map((ref) => (ref.fact === undefined ? `- ${ref.name}` : `- ${ref.name}: ${ref.fact}`));
  const blocks = [
    task.change,
    ...section("Contracts", contractLines),
    ...section("Map facts", task.facts.map((path) => `- ${path}`)),
    ...section("Files", (task.files ?? []).map((path) => `- ${path}`)),
    ...section("Tests", testLines(task.tests)),
  ];
  return blocks.join("\n\n");
}

const NON_EMPTY_STRING_SCHEMA = { type: "string", minLength: 1 };

const TEST_ENTRY_SCHEMA: Record<string, unknown> = {
  type: "object",
  properties: { file: NON_EMPTY_STRING_SCHEMA, kind: { type: "string", enum: [...TEST_KINDS] }, proves: NON_EMPTY_STRING_SCHEMA },
  required: ["file", "kind", "proves"],
};

/** JSON-schema properties of a task's body, shared by every action and tool that writes a task. */
export const TASK_BODY_PROPERTIES: Record<string, Record<string, unknown>> = {
  request: {
    type: "string",
    description: "A task as one text instead of `change` and `tests` (the supervisor's own tasks)",
  },
  change: {
    type: "string",
    description:
      "The one prose field: the outcome (what must hold afterwards, and why) and the place (files, section or function). Not how to edit: no steps, no code. Nothing another field holds: no file list, no contract text, no map fact, no test, no 'done' section",
  },
  contracts: {
    type: "array",
    description: "What the task builds against: contracts of the plan by `name`, `fact` = the path of one fact inside it",
    items: {
      type: "object",
      properties: { name: { type: "string", minLength: 1 }, fact: { type: "string", minLength: 1 } },
      required: ["name"],
    },
  },
  facts: {
    type: "array",
    description: "Map paths the coder must know (`map/<area>/<subject>`, e.g. `map/waves/task-storage`)",
    items: { type: "string", minLength: 1 },
  },
  tests: {
    type: "array",
    description:
      "Required with `change`: the tests the task writes or changes, `[]` = no test. `kind` acceptance: proves the task done, its file is removed before the merge; lasting: stays in the repository",
    items: TEST_ENTRY_SCHEMA,
  },
};
