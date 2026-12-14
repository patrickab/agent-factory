/**
 * The approval of a plan as its run facts show it: each plan store it creates records its spec inputs once.
 * Uses the wave fixture (`wave-test-kit.ts`) for a home with a faked `pi`.
 */
import { expect } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { readRunFacts, recordRunFact } from "../base/run-facts.ts";
import { loadDefaults } from "../base/settings.ts";
import { callAction } from "../core.ts";
import { git } from "../task/core-test-kit.ts";
import { listWaves } from "../wave/wave-store.ts";
import { caseDir, commit, useWaveFixture } from "../wave/wave-test-kit.ts";
import { openBrainstorm } from "./brainstorm.ts";
import { startApprovedPlan } from "./plan-approval.ts";
import { specificationMarkdown } from "./plan-store.ts";

const test = useWaveFixture();

const FACTORY_YAML = "gates: []\n";
const HEADED_SOURCE = "/** Says hello. */\nexport const hello = 1;\n";
const BARE_SOURCE = "export const bare = 2;\n";

test("approving a plan records one spec_inputs fact per plan store, with its specifications and the repository's size and map", async () => {
  process.env.MEMORY_STORE_ROOT = join(caseDir, "stores");
  const repo = join(caseDir, "inputs");
  mkdirSync(repo);
  git(repo, "init", "--quiet", "-b", "main");
  mkdirSync(join(caseDir, "agent", "factory"), { recursive: true });
  writeFileSync(join(caseDir, "agent", "factory", "models.yaml"), Bun.YAML.stringify(Object.values(loadDefaults().models)));
  writeFileSync(join(repo, "binary.dat"), Buffer.from([1, 0, 2]));
  writeFileSync(join(repo, "headed.ts"), HEADED_SOURCE);
  writeFileSync(join(repo, "bare.ts"), BARE_SOURCE);
  commit(repo, "factory.yaml", FACTORY_YAML, "init");
  await callAction("repos.add", {}, { cwd: repo });
  const brainstorm = await openBrainstorm(repo);
  const estimated = await brainstorm.logs.specification.add({ plan_name: "p", title: "feat: a", today: [], requirements: ["REQ a1", "REQ a2"], constraints: [], estimate: "two days" }, "user");
  const unestimated = await brainstorm.logs.specification.add({ plan_name: "p", title: "feat: b", today: ["today"], requirements: ["REQ b"], constraints: [] }, "user");
  await brainstorm.logs.plan.add({ plan_name: "p", approved: "yes" }, "user");

  await startApprovedPlan(repo, "p", {});
  await startApprovedPlan(repo, "p", {});

  const store = `${basename(repo)}/p`;
  const [wave] = await listWaves({ repo });
  // The wave's own fact names its plan, which a wave-scoped read follows to the plan's spec inputs.
  await recordRunFact({ fact: "wave", at: new Date().toISOString(), wave: wave.declaration.id, plan: store, repo, base: "main", factoryYaml: null });
  const { specInputs } = await readRunFacts({ wave: wave.declaration.id });
  const textChars = (item: typeof estimated) => specificationMarkdown({ ...item, repo }).length;
  expect(specInputs.map(({ at: _at, ...inputs }) => inputs)).toEqual([
    {
      plan: store,
      repo: {
        sourceFiles: 3,
        sourceChars: FACTORY_YAML.length + HEADED_SOURCE.length + BARE_SOURCE.length,
        // repo-map's module tree holds every tracked file: factory.yaml, bare.ts and binary.dat have no note
        map: { unexplored: 3, stale: 0, check: 0, current: 1 },
      },
      specifications: [
        { id: estimated.id, requirements: 2, textChars: textChars(estimated), estimate: "two days" },
        { id: unestimated.id, requirements: 1, textChars: textChars(unestimated), estimate: null },
      ],
    },
  ]);
}, 30_000);
