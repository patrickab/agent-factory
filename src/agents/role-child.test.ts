import { beforeEach, describe, expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { caseDir, git, makeRepo, noted, until, useCoreFixture } from "../task/core-test-kit.ts";
import type { PiEvent } from "../pool/pi-slot-host.ts";
import { lookPiSlots, type PiSlot, type SlotOwner } from "../pool/pi-slots.ts";
import { contextPart, readAgentContexts } from "./agent-contexts.ts";
import { rateLimitError, runRoleChild, withRoleSlot, type RoleLaunch } from "./role-child.ts";
import { saveDeadTaskWork } from "../task/merge.ts";

useCoreFixture();

const assistantEnd = (usage: unknown): PiEvent => ({ type: "message_end", message: { role: "assistant", usage } });

const RATE_LIMIT_MESSAGE = '429 {"type":"error","error":{"type":"rate_limit_error","message":"This request would exceed the rate limit"}}';
const assistantError = (errorMessage: string): PiEvent => ({ type: "message_end", message: { role: "assistant", stopReason: "error", errorMessage, usage: {} } });

describe("rateLimitError", () => {
  test.each([
    ["a 429 error", [assistantError(RATE_LIMIT_MESSAGE)], RATE_LIMIT_MESSAGE],
    ["a rate_limit_error", [assistantError("rate_limit_error: slow down")], "rate_limit_error: slow down"],
    ["another error", [assistantError("500 internal")], null],
    ["a 429 followed by a successful turn", [assistantError(RATE_LIMIT_MESSAGE), assistantEnd({})], null],
    ["no message_end", [{ type: "agent_start" }], null],
  ] as const)("%s", (_, events, expected) => {
    expect(rateLimitError(events)).toBe(expected);
  });
});

const HOST_TEST_TIMEOUT_MS = 60_000;
const REVIEWER = { tier: "small", model: "test/reviewer", thinking: null } as const;

describe("role children in pi-slots, with the host's fake pi", () => {
  let repo: string;
  beforeEach(() => {
    process.env.FACTORY_PI_SLOTS = "4";
    repo = makeRepo(true, "repo");
  });

  const head = () => git(repo, "rev-parse", "HEAD");
  const slotRequest = (owner: SlotOwner = { kind: "wave", id: "w1" }, cancelled = () => false, session?: { dir: string; id: string }) => ({ repo, checkout: { commit: head() }, owner, child: false, session, cancelled, saveDeadHolderWork: saveDeadTaskWork });
  const roleLaunch = (slot: PiSlot, overrides: Partial<RoleLaunch> = {}): RoleLaunch => ({
    slot,
    dir: join(caseDir, "reviews"),
    sessionId: "wave-session",
    agentRole: "reviewer",
    handle: "reviewer:w1",
    caller: { kind: "wave", id: "w1" },
    agent: REVIEWER,
    rolePrompt: "Be strict.",
    prompt: "review it",
    log: () => {},
    cancelled: () => false,
    ...overrides,
  });

  test("releases the lease whether the run throws or settles", async () => {
    const thrower = { kind: "wave" as const, id: "throws" };
    const settler = { kind: "plan" as const, id: "settles" };
    expect(await withRoleSlot(slotRequest(thrower), async () => Promise.reject(new Error("boom"))).catch((error: Error) => error.message)).toBe("boom");
    expect(await withRoleSlot(slotRequest(settler), async () => "done")).toBe("done");
    const owners = (await lookPiSlots()).slots.map((entry) => entry.owner);
    expect(owners).not.toContainEqual(thrower);
    expect(owners).not.toContainEqual(settler);
  });

  test(
    "a branch moved during a run is no edit of the role child",
    async () => {
      git(repo, "branch", "B");
      const gate = join(caseDir, "gate");
      process.env.FAKE_PI_GATE = gate;
      const merged = git(repo, "commit-tree", `${head()}^{tree}`, "-p", head(), "-m", "merged");
      const run = await withRoleSlot({ ...slotRequest(), checkout: { commit: git(repo, "rev-parse", "B") } }, async (slot) => {
        const running = runRoleChild("reviewer", roleLaunch(slot));
        await until(() => noted("rpc").some((command) => (command as { type: string }).type === "prompt"));
        git(repo, "update-ref", "refs/heads/B", merged);
        writeFileSync(gate, "");
        return await running;
      });
      expect(git(repo, "rev-parse", "B")).toBe(merged);
      expect(run).toMatchObject({ end: { kind: "settled" }, edited: [] });
    },
    HOST_TEST_TIMEOUT_MS,
  );

  test(
    "the put-back of an edited folder leaves a branch merged during the run at the merged commit",
    async () => {
      git(repo, "branch", "B");
      const gate = join(caseDir, "gate");
      process.env.FAKE_PI_GATE = gate;
      const start = head();
      const merged = git(repo, "commit-tree", `${start}^{tree}`, "-p", start, "-m", "merged");
      const run = await withRoleSlot({ ...slotRequest(), checkout: { commit: git(repo, "rev-parse", "B") } }, async (slot) => {
        const running = runRoleChild("reviewer", roleLaunch(slot));
        await until(() => noted("rpc").some((command) => (command as { type: string }).type === "prompt"));
        git(repo, "update-ref", "refs/heads/B", merged);
        writeFileSync(join(slot.dir, "edited.txt"), "edit");
        writeFileSync(gate, "");
        return await running;
      });
      expect(run?.edited).toContain("edited.txt");
      expect(git(repo, "rev-parse", "B")).toBe(merged);
    },
    HOST_TEST_TIMEOUT_MS,
  );

  test(
    "a resumed session keeps its system prompt file",
    async () => {
      const file = join(caseDir, "reviews", "system-prompt.md");
      await withRoleSlot(slotRequest(), (slot) => runRoleChild("reviewer", roleLaunch(slot)));
      expect(readFileSync(file, "utf8")).toContain("Be strict.");
      writeFileSync(file, "KEPT");
      await withRoleSlot(slotRequest(), (slot) => runRoleChild("reviewer", roleLaunch(slot, { rolePrompt: "Be lenient." })));
      expect(readFileSync(file, "utf8")).toBe("KEPT");
    },
    HOST_TEST_TIMEOUT_MS,
  );

  test(
    "records each run's context: composed parts on a new session, the kept system prompt and the message on a resume",
    async () => {
      const dir = join(caseDir, "reviews");
      const promptParts = [contextPart("instruction", "input", false, "## Do\n\nreview it"), contextPart("gates", "input", false, "all passed")];
      const composedPrompt = promptParts.map((part) => part.text).join("\n\n");
      await withRoleSlot(slotRequest(), (slot) => runRoleChild("reviewer", { ...roleLaunch(slot), prompt: composedPrompt, promptParts }));
      await withRoleSlot(slotRequest(), (slot) => runRoleChild("reviewer", { ...roleLaunch(slot), prompt: "go on" }));
      const [first, second] = await readAgentContexts({ dir, id: "wave-session" });
      const stable = (parts: typeof promptParts) => parts.filter((part) => part.stable);
      const volatile = (parts: typeof promptParts) => parts.filter((part) => !part.stable);
      expect(stable(first.parts).map((part) => part.text).join("\n\n")).toBe(readFileSync(join(dir, "system-prompt.md"), "utf8"));
      expect(volatile(first.parts)).toEqual(promptParts);
      expect(first.cacheShare).toBe(5 / 106);
      expect(stable(second.parts).map((part) => part.name)).toEqual(["system-prompt.md"]);
      expect(volatile(second.parts).map(({ name, text }) => ({ name, text }))).toEqual([{ name: "message", text: "go on" }]);
    },
    HOST_TEST_TIMEOUT_MS,
  );
});
