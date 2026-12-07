# map/planner/plan-flow — How a plan runs from its plan file once wave plan/turn is built: planner, execution plan, late declaration, chain tools and flush; where each part lives and the traps

- [rqq] Planner brainstorm tool and flush. src/brainstorm.ts: BRAINSTORM_RECORDS :77 = idea, question, decision, plan, specification; PLANNER_RECORDS :173 = decision, specification (used :185, :217 when name === "planner"); findBrainstorm(repo) :235.
Planner wiring: PLANNER_BRAINSTORM_TOOL = "brainstorm" (src/planner.ts:165); brainstormSection :167 (empty when no findBrainstorm(repo)) passed to compose as `brainstorm` (plannerBrief :172, :176); ROLE_SETTINGS.planner (role-settings.ts:56); the child registers `brainstorm.role("planner").tool(...)` in reviewer-tool.ts:540-542 (repo from agentValue(PLANNER_REPO_ENV); env set in runPlannerTurn planner.ts:211).
Flush: planner-runner.ts imports flushApprovedPlan, calls it first in nextCause (:73). src/feature-brainstorm.ts: approvedSpecifications :40; flushApprovedPlan :66 (writePlanFile :71; never advancePlan); brainstorm.flush handler writePlanFile :106, advancePlan :107 when changed.
(explored at e43ab589acf37fd7498fa6fe29f58d3fd8bca4e2)
