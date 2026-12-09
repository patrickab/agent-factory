# map/unsorted/planner-role-wiring — Where a new read-only "planner" role would plug in: settings roles, prompts, runRoleChild, reviewer-tool env switch, cache env

- [ixu] Role-child tools register synchronously in src/pi/reviewer-tool.ts:511 (default export); REGISTER_CHILD_ROLE src/pi/reviewer-tool.ts:505 (architect entry :508 passes a lazy `store` callback reading requiredValue(ARCHITECT_PLAN_ENV)); requiredValue :437; registerArchitectTools :379. No planner tools remain. Fake pi in src/core-test-kit.ts calls tools directly.
(explored at cd9c0b40f19f2dbdd9d161f32a480dcc2445d319)
