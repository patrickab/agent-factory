/** The preview tools against a real preview pool under the core fixture: whose a claim is, and that a settled pi frees its slot. */
import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { assignAgentValues, caseDir, git, makeRepo, until, useCoreFixture } from "../task/core-test-kit.ts";
import { listPreviewSlots, type PreviewHolder, releasePreviewSlot } from "../pool/preview-slots.ts";
import type { AgentRole } from "../agents/agent-roles.ts";
import { writeTask } from "../task/tasks.ts";
import { REVIEW_TASK_ENV, REVIEW_WAVE_ENV } from "./agent-values.ts";
import { previewHolder, registerPreviewTools } from "./preview-tools.ts";

/** The repository's runner (contract preview-slots section 2): serves its pid; exits once the stop file exists. */
const RUNNER_STAND_IN = `import { existsSync } from "node:fs";
Bun.serve({ hostname: "127.0.0.1", port: Number(process.env.PREVIEW_PORT), fetch: () => Response.json({ pid: process.pid }) });
setInterval(() => { if (existsSync(process.env.PREVIEW_TEST_STOP)) process.exit(0); }, 50);
`;
const SESSION = "coder-session";
const TASK = "abc10000-0000-4000-8000-000000000001";

let stopFile = "";
let unassign = () => {};
const runnerPids = new Set<number>();

// Registered before the fixture's hooks, so it runs while the case's environment still holds.
afterEach(async () => {
  unassign();
  await releasePreviewSlot();
  writeFileSync(stopFile, "");
  await until(() => [...runnerPids].every((pid) => !existsSync(`/proc/${pid}`)));
  runnerPids.clear();
});

useCoreFixture();

beforeEach(async () => {
  stopFile = join(caseDir, "stop-runners");
  const portBase = 20_000 + Math.floor(Math.random() * 1000) * 30;
  Object.assign(process.env, { FACTORY_PREVIEW_SLOTS: "1", FACTORY_PREVIEW_PORT_BASE: String(portBase), PREVIEW_TEST_STOP: stopFile });
  await writeTask({
    id: TASK,
    repo: "/repo",
    branch: "b",
    title: "feat: t",
    sessionId: SESSION,
    sessionDir: "/sessions",
    createdAt: "2026-01-01T00:00:00.000Z",
    tag: "t",
    plan: null,
    wave: null,
    origin: null,
    start: "",
  });
});

const holderCases: { role: AgentRole; values: Record<string, string>; holder: PreviewHolder }[] = [
  { role: "coder", values: {}, holder: { task: TASK, role: "coder" } },
  { role: "documenter", values: {}, holder: { task: TASK, role: "coder" } },
  { role: "reviewer", values: { [REVIEW_TASK_ENV]: "task-r", [REVIEW_WAVE_ENV]: "wave-r" }, holder: { task: "task-r", role: "reviewer" } },
  { role: "reviewer", values: { [REVIEW_WAVE_ENV]: "wave-r" }, holder: { task: "wave-r", role: "reviewer" } },
];

test.each(holderCases)("the holder of a $role with $values is $holder", async ({ role, values, holder }) => {
  unassign = assignAgentValues({ FACTORY_AGENT_ROLE: role, ...values });
  expect(await previewHolder(role, SESSION)).toEqual(holder);
});

test("a slot held through preview_claim is free once the pi settles", async () => {
  const repo = makeRepo(false);
  writeFileSync(join(repo, "factory.yaml"), Bun.YAML.stringify({ preview_slot: { runner: ["bun", "serve.ts"] } }));
  writeFileSync(join(repo, "serve.ts"), RUNNER_STAND_IN);
  git(repo, "add", "-A");
  git(repo, "commit", "--quiet", "-m", "preview");

  const tools = new Map<string, any>();
  const handlers = new Map<string, (() => Promise<void>)[]>();
  const pi = {
    registerTool: (tool: any) => tools.set(tool.name, tool),
    on: (event: string, handler: () => Promise<void>) => handlers.set(event, [...(handlers.get(event) ?? []), handler]),
  };
  registerPreviewTools(pi as unknown as ExtensionAPI, () => "coder");
  const ctx = { cwd: repo, sessionManager: { getSessionId: () => SESSION } };

  const claim = await tools.get("preview_claim").execute("call", {}, undefined, undefined, ctx);
  expect(claim.isError).toBeUndefined();
  runnerPids.add(((await (await fetch(claim.details.url)).json()) as { pid: number }).pid);
  expect((await listPreviewSlots()).slots[0]?.holder).toEqual({ task: TASK, role: "coder" });

  for (const handler of handlers.get("agent_settled") ?? []) await handler();
  expect((await listPreviewSlots()).slots[0]?.holder).toBeNull();
});
