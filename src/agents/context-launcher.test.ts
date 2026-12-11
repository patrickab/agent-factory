/** Every role's initial context (`context-launcher.ts`) from a temp root. */
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compose } from "./context-launcher.ts";
import { PROMPT_ORCHESTRATOR, SCOUT_BRIEF_INSTRUCTION } from "./prompts.ts";

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "context-launcher-"));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

function writeRoot(files: Record<string, string>): void {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(root, path, ".."), { recursive: true });
    writeFileSync(join(root, path), text);
  }
}
test("compose's parts: stable ones join to system, volatile ones to first, named by export, file or input", async () => {
  writeRoot({ "AGENTS.md": "AGENTS-RULES" });
  const joined = (parts: { text: string }[]): string => parts.map((part) => part.text).join("\n\n");
  for (const role of ["orchestrator", "scout"] as const) {
    const context = await compose(role, { root, rolePrompt: "ROLE", moduleMap: "", concern: "CONCERN", tasks: "", header: "HEADER" });
    expect(joined(context.parts.filter((part) => part.stable))).toBe(context.system);
    expect(joined(context.parts.filter((part) => !part.stable))).toBe(context.first);
    expect(context.parts.some((part) => part.name === "moduleMap" || part.name === "tasks")).toBe(false);
    expect(context.parts.find((part) => part.name === "AGENTS.md")?.source).toBe(join(root, "AGENTS.md"));
    expect(context.parts.find((part) => part.name === (role === "scout" ? "concern" : "header"))?.source).toBe("input");
    for (const part of context.parts) expect(part.tokens).toBe(Math.ceil(part.chars / 4));
  }
  const orchestrator = await compose("orchestrator", { root, rolePrompt: "ROLE" });
  expect(orchestrator.parts.find((part) => part.text === PROMPT_ORCHESTRATOR)).toMatchObject({ name: "PROMPT_ORCHESTRATOR", source: "src/agents/prompts.ts" });
  const scout = await compose("scout", { root, concern: "CONCERN" });
  expect(scout.parts.at(-1)).toMatchObject({ name: "SCOUT_BRIEF_INSTRUCTION", text: SCOUT_BRIEF_INSTRUCTION });
});
