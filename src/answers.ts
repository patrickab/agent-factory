/**
 * `agent-factory/answers`: the answer types of `waves.list`, `brainstorm.get` and `plans.get`, and one sample of each
 * (contract `factory-answer-types`), for clients such as gigachad-bot.
 * - Type-only re-exports plus the generated `answer-samples.ts`: importing it starts nothing and reads no file
 *   (`answers.test.ts` checks the import closure); a value import here would load the factory with it
 */
export type { PlanAnswer } from "./feature-plans.ts";
export type { BrainstormAnswer, WavesListAnswer } from "./wave-views.ts";
export { ANSWER_SAMPLES } from "./answer-samples.ts";
