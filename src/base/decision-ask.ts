/**
 * Structured asks to the supervisor (contract decision-ask): the optional params both ask tools add beside `question`
 * (coder `factory_ask_supervisor`, orchestrator `ask_supervisor`), their one validator and their plain-text rendering.
 * - Any of `problem`, `implications`, `options`, `default` makes an ask structured; then every rule holds or the
 *   validator throws an error naming the broken rule. Without them the ask is free text (`question` may span lines)
 * - The rendering is what every text reader shows (notices, the orchestrator's answer turn, task detail)
 */
import { arr, bool, obj, opt, str } from "@earendil-works/pi-schema";
import type { DecisionAsk, DecisionOption } from "../answers.ts";

/** The structured fields an ask tool's params spread beside its own `question`. */
export const DECISION_ASK_PARAMS = {
  problem: opt(str({ description: "Structured ask: the problem that needs the decision" })),
  implications: opt(str({ description: "Structured ask: what the decision affects" })),
  options: opt(
    arr(
      obj({
        label: str({ description: "Short name of the option, unique within the ask" }),
        implications: str({ description: "What taking this option means" }),
        recommended: opt(bool({ description: "True on exactly one option: the one you would take" })),
      }),
      { description: "Structured ask: at least 2 ways to decide" },
    ),
  ),
  default: opt(str({ description: "Structured ask: the label of the option taken when nobody answers" })),
};

/** What an ask tool receives: `question` and, for a structured ask, the fields of `DECISION_ASK_PARAMS`. */
export type AskParams = { question: string; problem?: string; implications?: string; options?: DecisionOption[]; default?: string };

/** The structured ask in `params`, or null for a free-text ask; throws naming the first broken rule. */
export function decisionAsk(params: AskParams): DecisionAsk | null {
  const { question, problem, implications, options, default: defaultLabel } = params;
  const isStructured = [problem, implications, options, defaultLabel].some((field) => field !== undefined);
  if (!question.trim()) throw new Error("question must not be empty");
  if (!isStructured) return null;
  if (question.includes("\n")) throw new Error("question of a structured ask must be one line");
  if (!problem?.trim()) throw new Error("problem must not be empty in a structured ask");
  if (!implications?.trim()) throw new Error("implications must not be empty in a structured ask");
  if (!options || options.length < 2) throw new Error("options must hold at least 2 options in a structured ask");
  const labels = options.map((option) => option.label);
  if (labels.some((label) => !label.trim())) throw new Error("every option needs a non-empty label");
  if (new Set(labels).size !== labels.length) throw new Error("option labels must be unique within the ask");
  if (options.some((option) => !option.implications.trim())) throw new Error("every option needs non-empty implications");
  const recommendedCount = options.filter((option) => option.recommended === true).length;
  if (recommendedCount !== 1) throw new Error(`exactly one option must be recommended, got ${recommendedCount}`);
  if (defaultLabel !== undefined && !labels.includes(defaultLabel)) throw new Error(`default "${defaultLabel}" names no option's label`);
  return { question, problem, implications, options, ...(defaultLabel === undefined ? {} : { default: defaultLabel }) };
}

/** The ask as plain text: question, problem, implications, then each option with the recommended and default marked. */
export function renderDecisionAsk(ask: DecisionAsk): string {
  const optionLines = ask.options.map((option) => {
    const marks = [option.recommended ? "recommended" : "", option.label === ask.default ? "default" : ""].filter(Boolean);
    const markText = marks.length ? ` (${marks.join(", ")})` : "";
    return `- ${option.label}${markText}: ${option.implications}`;
  });
  return [ask.question, `Problem: ${ask.problem}`, `Implications: ${ask.implications}`, "Options:", ...optionLines].join("\n");
}
