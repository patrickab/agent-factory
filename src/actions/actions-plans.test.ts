/** `plans.get`'s agent text (`actions-plans.ts`): one line per specification by default, the whole plan document with `full`. */
import { expect, test } from "bun:test";
import { actionView } from "./factory-tool.ts";
import { ANSWER_VERSIONS, type PlanAnswer } from "../answers.ts";

const SPECIFICATION_COUNT = 12;
const DEFAULT_TEXT_LIMIT_CHARS = 3000;
const LONG_REQUIREMENT = "a requirement long enough that a dozen of them fill several thousand characters. ".repeat(5);

function planWithLongSpecifications(): PlanAnswer {
  const specifications = Array.from({ length: SPECIFICATION_COUNT }, (_, index) => ({
    id: `specification-${index + 1}`,
    title: `feat: part ${index + 1}`,
    repo: "/home/me/git/app",
    today: ["Nothing yet."],
    requirements: [LONG_REQUIREMENT],
    constraints: [],
    from: [],
    cost: 1.5,
    waves: [`app/w${index + 1}`],
  }));
  const waves = specifications.map((specification, index) => ({
    id: `0000000${index}-0000-4000-8000-000000000000`,
    tag: `app/w${index + 1}`,
    title: specification.title,
    stage: "merged" as const,
    specifications: [specification.id],
    cost: 1.5,
    tasks: [{ key: "build", title: specification.title, state: "done" as const, commit: null, files: ["src/a.ts"] }],
  }));
  return { version: ANSWER_VERSIONS["plans.get"], plan: "/home/me/git/app/plan", stage: "open", landed: null, landingFailure: null, minorsWaves: [], specifications, waves, unknown: [] };
}

test("plans.get's text lists each specification on one line by default and the whole plan document with full", () => {
  const plan = planWithLongSpecifications();
  const { text: defaultText } = actionView("plans.get", { plan: plan.plan }, plan);
  const { text: fullText } = actionView("plans.get", { plan: plan.plan, full: true }, plan);

  const specificationLines = defaultText.split("\n").filter((line) => /specification-\d+/.test(line));
  expect(specificationLines).toHaveLength(SPECIFICATION_COUNT);
  expect(defaultText).not.toContain(LONG_REQUIREMENT.trim());
  expect(defaultText.length).toBeLessThan(DEFAULT_TEXT_LIMIT_CHARS);
  for (const specification of plan.specifications) expect(fullText).toContain(`## ${specification.id}: ${specification.title}`);
  expect(fullText).toContain(LONG_REQUIREMENT.trim());
});
