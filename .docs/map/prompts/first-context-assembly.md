# map/prompts/first-context-assembly — Order of system-prompt parts and first messages/briefs per role, volatile content, cache env, tests (865348d)

- [h5r] TESTS on prompt/brief text: not re-surveyed after the context-launcher change; the earlier fact (assertions on coderFirstMessage, planner/architect/orchestrator brief order, old map headings and reading-list sections) no longer holds. Read the tests next to src/context-launcher.ts and the launcher's callers before relying on any. Non-prompt facts: orchestrator pointer line "A wave needs orchestrating: its brief is in <file>, read it with the read tool." is unchanged (parsed by orchestrator.ts turnSubject).
(explored at db814f3)
(explored at db814f32c8cd702f49326b04eeb3d010e07113e4)
- [t1e] CONTEXT LAUNCHER (src/context-launcher.ts): `CONTEXTS: Record<ContextRole, RoleContext>` :99 (module-private); ContextRole :33; ContextPart :78 (string fragment, `{file:[paths], heading?}`, `{input, heading?}`); REPOSITORY_RULES :87, MAP :88 ("## The repository's map"), MODULE_MAP :89, MODULE_MAP_PART :92. `compose(role, inputs)` :211 returns {system, first, watch}.
CALLERS of compose: runner.ts:207 (coder-kind system), launch.ts:134 (coder first message), review.ts:294 (role child system), review.ts:426 (task-reviewer first), review-each.ts:134 (reviewer first) and :162 (reviewer-fit first), orchestrator.ts:197, planner.ts:175, architect.ts:84 (briefs), scout-runner.ts:44 (scout first only). Orchestrator's brief has no map section; scout's first has module-map part and map listing. Repo role prompt: coder via Pi ROLE_SECTION, reviewer via rolePrompt input.
(explored at cce544b)
(explored at cce544bdefb46f86eaecb54f2fc4eed6819ff36d)
- [681] ROLE-CHILD LAUNCH (review.ts runRoleChildOnce :281): compose(role, {root: folder, repo, rolePrompt, mapListing, mapFiles}) :294; map is read only when the file is due (:292); system written to system-prompt.md when due; DIFF_WATCH_ENV (:278) carries compose's watch when it has diffs (:301). Run happens in a pi-slot host via runInHost, not a spawned argv. Cache env: ROLE_SETTINGS[role].cacheRetention is "short" for every role (role-settings.ts:32-57), exported as PI_CACHE_RETENTION (:90); wave reviewer no longer "long". Prompt fragments are exported constants of src/prompts.ts.
(explored at cce544b)
(explored at cce544bdefb46f86eaecb54f2fc4eed6819ff36d)
