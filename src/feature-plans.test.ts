import { describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { openBrainstorm } from "./brainstorm.ts";
import { approvedPlanStore, caseDir, expectError, git, makeRepo, startPlanStore, useCoreFixture } from "./core-test-kit.ts";
import type { PlanSpecification } from "./answers.ts";
import { planSpecifications, specificationMarkdown, syncPlanBranch } from "./feature-plans.ts";

useCoreFixture();

describe("planSpecifications", () => {
  test("answers the plan record's specifications of the plan's own repository, [] without one, not_found without a plan record", async () => {
    mkdirSync(join(caseDir, "stores"), { recursive: true });
    const repo = makeRepo(true, "planned");
    const otherRepo = makeRepo(true, "other");
    const idea = await (await openBrainstorm(repo)).logs.idea.add({ title: "an idea" }, "user");
    const own = { title: "feat: own", today: ["T"], requirements: ["R"], constraints: ["C"], from: [idea.id] };
    const { plan, specificationIds } = await approvedPlanStore(repo, [own, { title: "feat: named", repo }, { title: "feat: elsewhere", repo: otherRepo }]);
    await (await openBrainstorm(repo)).logs.specification.add({ plan_name: "another-plan", title: "feat: other plan" }, "user");
    const [ownId, namedId] = specificationIds;
    expect(await planSpecifications(plan.plan)).toEqual([
      { id: ownId!, repo, ...own },
      { id: namedId!, title: "feat: named", repo, today: [], requirements: [], constraints: [], from: [] },
    ]);

    const { plan: withoutSpecifications } = await approvedPlanStore(repo);
    expect(await planSpecifications(withoutSpecifications.plan)).toEqual([]);

    const { plan: withoutRecord } = await startPlanStore(repo);
    await expectError(planSpecifications(withoutRecord), "not_found");
  });
});

describe("syncPlanBranch", () => {
  const commit = (cwd: string, file: string, text: string) => {
    writeFileSync(join(cwd, file), text);
    git(cwd, "add", file);
    git(cwd, "commit", "-qm", `feat: ${file}`);
    return git(cwd, "rev-parse", "HEAD");
  };
  const cases: { name: string; central?: [string, string]; target?: [string, string]; moves: "none" | "fast-forward" | "merge"; conflicts: string[] }[] = [
    { name: "up to date", moves: "none", conflicts: [] },
    { name: "no own commits", target: ["landed.txt", "landed\n"], moves: "fast-forward", conflicts: [] },
    { name: "diverged", central: ["planned.txt", "planned\n"], target: ["landed.txt", "landed\n"], moves: "merge", conflicts: [] },
    { name: "conflicting", central: ["a.txt", "planned\n"], target: ["a.txt", "landed\n"], moves: "none", conflicts: ["a.txt"] },
  ];
  test.each(cases)("$name", async ({ name, central, target, moves, conflicts }) => {
    mkdirSync(join(caseDir, "stores"), { recursive: true });
    const repo = makeRepo(true, name.replaceAll(" ", "-"));
    const plan = await startPlanStore(repo);
    const centralBefore = central === undefined ? git(repo, "rev-parse", plan.branch) : commit(plan.worktree, ...central);
    const targetTip = target === undefined ? git(repo, "rev-parse", plan.target) : commit(repo, ...target);

    const synced = await syncPlanBranch(plan);

    const centralAfter = git(repo, "rev-parse", plan.branch);
    const expectedTip = { none: centralBefore, "fast-forward": targetTip, merge: centralAfter }[moves];
    expect(synced).toEqual({ tip: expectedTip, conflicts });
    expect(centralAfter).toBe(expectedTip);
    expect(git(plan.worktree, "rev-parse", "HEAD")).toBe(expectedTip);
    if (moves === "merge") expect(git(repo, "rev-list", "--parents", "-n", "1", centralAfter)).toBe(`${centralAfter} ${centralBefore} ${targetTip}`);
  });
});

test("specificationMarkdown renders a specification as the goal the approval stored for it", () => {
  const specification: PlanSpecification = {
    id: "specification-19",
    title: "chore(store): no tracked .docs and no tests in the real root",
    repo: "/repo",
    today: ["Rendered .docs files are tracked; tests have written stores into ~/.pi/memory_store"],
    requirements: ["Tracked .docs/map and .docs/module-map.md are removed", "Tests never write into the real store root: running without an isolated root fails loudly"],
    constraints: ["Evidence and line refs in ~/git/gigachad-bot/review2-agent-factory.md and review2-memory-store.md"],
    from: ["idea-40"],
  };
  // The goal of the wave declared for specification-19 before the plan file was removed.
  const storedGoal =
    "## specification-19: chore(store): no tracked .docs and no tests in the real root\n\nFrom: specification-19\n\n### Today\n- Rendered .docs files are tracked; tests have written stores into ~/.pi/memory_store\n\n### Requirements\n- Tracked .docs/map and .docs/module-map.md are removed\n- Tests never write into the real store root: running without an isolated root fails loudly\n\n### Constraints\n- Evidence and line refs in ~/git/gigachad-bot/review2-agent-factory.md and review2-memory-store.md\n";
  expect(specificationMarkdown(specification)).toBe(storedGoal);
});
