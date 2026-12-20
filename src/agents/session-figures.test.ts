import { describe, expect, test } from "bun:test";
import { outputBeforeFirstFileChange, sessionFigures, sumFigures } from "./session-figures.ts";
import type { SessionFigures } from "../answers.ts";

const at = (second: number) => new Date(Date.UTC(2025, 0, 1, 0, 0, second)).toISOString();
const usage = (output: number, reasoning?: number) => ({ input: 10, output, cacheRead: 100, cacheWrite: 5, reasoning, cost: { total: 0.1 } });

const user = (second: number) => ({ type: "message", timestamp: at(second), message: { role: "user", content: [{ type: "text", text: "go" }] } });
const assistant = (second: number, output: number, calls: { name: string; arguments: unknown }[] = [], reasoning?: number) => ({
  type: "message",
  timestamp: at(second),
  message: { role: "assistant", content: calls.map((call) => ({ type: "toolCall", id: `${second}-${call.name}`, ...call })), usage: usage(output, reasoning) },
});
// `callSecond`: the second of the assistant message that made the call.
const result = (second: number, toolName: string, text: string, isError = false, callSecond = second - 1) => ({
  type: "message",
  timestamp: at(second),
  message: { role: "toolResult", toolCallId: `${callSecond}-${toolName}`, toolName, content: [{ type: "text", text }], isError },
});
const cacheWarm = { type: "usage", kind: "cache_warm", timestamp: at(59), usage: { input: 1000, output: 1, cacheRead: 0, cacheWrite: 0 } };

// `{"path":"abcdefg"}` is 18 characters: 5 tokens at 4 characters per token.
const readCall = { name: "read", arguments: { path: "abcdefg" } };
const writeCall = { name: "write", arguments: { path: "abcdefg" } };

const session = [
  { type: "session", timestamp: at(0) },
  user(1),
  assistant(4, 50, [readCall], 20),
  result(5, "read", "x".repeat(9)),
  assistant(7, 30, [writeCall]),
  result(8, "write", "denied", true),
  assistant(10, 8, [{ name: "bash", arguments: { command: "grep" } }]),
  result(11, "bash", "\n\nCommand exited with code 1", true),
  assistant(12, 6, [{ name: "bash", arguments: { command: "nope" } }]),
  result(13, "bash", "\n\nCommand exited with code 127", true),
  assistant(15, 2),
  cacheWarm,
];

describe("sessionFigures", () => {
  const figures = sessionFigures(session);

  test("output splits into reported reasoning, estimated tool arguments and the rest as text", () => {
    const toolArguments = 4 * 5; // each call's arguments as JSON are 18 characters
    expect(figures.output).toEqual({ total: 97, reasoning: 20, toolArguments, text: 97 - 20 - toolArguments });
  });

  test("text never drops below 0", () => {
    const longArguments = { name: "read", arguments: { path: "y".repeat(400) } };
    expect(sessionFigures([assistant(1, 3, [longArguments], 2)]).output.text).toBe(0);
  });

  test("input splits by kind over every model call", () => {
    expect(figures.input).toEqual({ total: 5 * 115 + 1000, cacheRead: 500, cacheWrite: 25, uncached: 50 + 1000 });
  });

  test("tools count calls, argument tokens and result tokens; an uncalled tool is absent", () => {
    expect(figures.tools).toEqual({
      read: { calls: 1, outTokens: 5, inTokens: 3 },
      write: { calls: 1, outTokens: 5, inTokens: 2 },
      bash: { calls: 2, outTokens: 10, inTokens: 7 + 8 },
    });
  });

  test("failed calls leave out a bash command that ran and exited non-zero", () => {
    expect(figures.failedCalls).toBe(2);
  });

  test("a silent exit 1 is a probe, counted apart from failed calls", () => {
    expect(figures.probes).toBe(1);
  });

  test("turns are assistant messages, a cache_warm entry is none", () => {
    expect(figures.turns).toBe(5);
  });

  test("peak context is the largest request input", () => {
    expect(figures.peakContext).toBe(1000);
  });

  test("waiting is on other parties only: a scout until its result, ask_supervisor until the next user message", () => {
    const scoutCall = { name: "scout", arguments: { concern: "x" } };
    const question = (name: string) => ({ name, arguments: { question: "q" } });
    const waiting = sessionFigures([
      user(0),
      assistant(10, 1, [scoutCall]),
      result(25, "scout", "report", false, 10),
      assistant(30, 1, [question("ask_supervisor")]),
      result(31, "ask_supervisor", "asked"),
      user(40),
      assistant(45, 1, [question("factory_ask_supervisor")]),
      result(46, "factory_ask_supervisor", "asked"),
      user(50),
    ]).waitingMs;
    expect(waiting).toBe((15 + 10) * 1000);
    expect(figures.waitingMs).toBe(0);
  });
});

describe("outputBeforeFirstFileChange", () => {
  test.each([
    ["counts the calls before the changing one, not its own", session, 50],
    ["is the whole output without a file change", session.filter((entry) => entry !== session[4]), 50 + 8 + 6 + 2 + 1],
    ["is 0 for an empty session", [], 0],
  ])("%s", (_case, entries, expected) => {
    expect(outputBeforeFirstFileChange(entries)).toBe(expected);
  });
});

describe("sumFigures", () => {
  test("is null for none", () => {
    expect(sumFigures([])).toBeNull();
  });

  test("adds every figure, merges tools and keeps the largest peak", () => {
    const first = sessionFigures([user(0), assistant(2, 10, [readCall], 4), result(3, "read", "1234")]);
    const second = sessionFigures([user(0), assistant(1, 20, [writeCall]), result(2, "write", "no", true)]);
    const expected: SessionFigures = {
      output: { total: 30, reasoning: 4, toolArguments: 10, text: 16 },
      input: { total: 230, cacheRead: 200, cacheWrite: 10, uncached: 20 },
      tools: { read: { calls: 1, outTokens: 5, inTokens: 1 }, write: { calls: 1, outTokens: 5, inTokens: 1 } },
      failedCalls: 1,
      probes: 0,
      turns: 2,
      peakContext: 115,
      waitingMs: 0,
    };
    expect(sumFigures([first, second, { ...first, peakContext: 7, turns: 0 }])?.peakContext).toBe(115);
    expect(sumFigures([first, second])).toEqual(expected);
  });
});
