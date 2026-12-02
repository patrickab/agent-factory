import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AGENT_VALUE_NAMES, ASSIGNMENT_ENV, agentValue, agentValues, isFactoryPi } from "./agent-values.ts";

const NAME = AGENT_VALUE_NAMES[1]!;
const dir = mkdtempSync(join(tmpdir(), "agent-values-"));
const file = join(dir, "assignment.json");
const saved = { assignment: process.env[ASSIGNMENT_ENV], value: process.env[NAME] };

function writeValues(values: Record<string, string>): void {
  writeFileSync(file, JSON.stringify({ role: "coder", systemPrompt: "", values, startedAt: 1 }));
}

afterEach(() => {
  for (const [key, value] of [[ASSIGNMENT_ENV, saved.assignment], [NAME, saved.value]] as const) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  rmSync(file, { force: true });
});

describe("agentValue and agentValues", () => {
  test("file values, re-read on every call", () => {
    process.env[ASSIGNMENT_ENV] = file;
    process.env[NAME] = "from-env";
    writeValues({ [NAME]: "one" });
    expect(agentValue(NAME)).toBe("one");
    expect(agentValues()).toEqual({ [NAME]: "one" });
    writeValues({ [NAME]: "two" });
    expect(agentValue(NAME)).toBe("two");
    expect(agentValues()).toEqual({ [NAME]: "two" });
  });

  test("no file means no assignment", () => {
    process.env[ASSIGNMENT_ENV] = file;
    process.env[NAME] = "from-env";
    expect(agentValue(NAME)).toBeUndefined();
    expect(agentValues()).toEqual({});
    expect(isFactoryPi()).toBe(true);
  });

  test("a malformed file throws naming the path", () => {
    process.env[ASSIGNMENT_ENV] = file;
    writeFileSync(file, "{");
    expect(() => agentValue(NAME)).toThrow(file);
  });

  test("without ASSIGNMENT_ENV there is no value and no factory pi", () => {
    delete process.env[ASSIGNMENT_ENV];
    process.env[NAME] = "from-env";
    expect(agentValue(NAME)).toBeUndefined();
    expect(agentValues()).toEqual({});
    expect(isFactoryPi()).toBe(false);
  });
});
