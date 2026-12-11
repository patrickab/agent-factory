import { describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { openBrainstorm } from "./brainstorm.ts";
import { approvedPlanStore, caseDir, expectError, git, makeRepo, startPlanStore, useCoreFixture } from "../task/core-test-kit.ts";
import { planSpecifications, syncPlanBranch } from "./plan-store.ts";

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
