# map/map/repo-map-swap — Factory side of replacing src/repo-map.ts by the repo-map package (~/git/repo-map ts/)

- [rh6] Package API (async, options objects; facts as at 55b8aff, package side not rechecked): readMap(store, repoDir, {root,paths,tip}) map-facts/read.ts:21; mapListing/renderMap/mapFacts sync; mapFactsOf :72; staleFacts :87; mapWrite({store,commit,path,text,description,id,root}) write.ts:28 (requires file:line cite, hex commit); mapRetire :65; mapMove :83; repoStoreName git.ts:105; staleOfRepository(dir) plugin.ts:27. Factory side: the swap is done, src/repo-map.ts is gone; importers are listed in the sbm fact.
(explored at 6315923bf060145f1319ffaeb0edeb6c8af83255)
(explored at 6315923bf060145f1319ffaeb0edeb6c8af83255)
- [p02] Module-map side of the package (~/git/repo-map ts/) and its factory touch points (swap done: src/repo-map.ts no longer exists; factory imports from "repo-map"):
- descriptions live in the memory-store Log `module-map` of the repo store (descriptionLog module-map/descriptions.ts:41), default root (MEMORY_STORE_ROOT env); readDescriptions :78, writeDescriptions(dir,[{path,line}],by) :110 checks paths in readTree and one-line text, stamps HEAD of `dir`; removeDescriptions :125 throws for a path without description (as at e43ab58).
- TRAP: a scout's folder is at its snapshot commit; a description written from a scout is stamped with that commit and reads as `changed` once it is pruned (staleness.ts reasonOfDescription).
- readModuleMap(dir) module-map/index.ts:27; staleEntries staleness.ts:107 covers the WHOLE tree; staleOfRepository plugin.ts:27 has no area filter.
- Factory map tool registration via registerMapTools (src/pi/map-tools.ts:145; MAP_TOOLS :13, tools map_read :40, map_move :91): coder src/pi/index.ts:137 (map_read, map_write); orchestrator src/pi/reviewer-tool.ts:201 (map_read, map_write, map_retire, module_map_write); planner :463 (map_read, map_move, map_retire); architect :507 (map_read); scout src/pi/scout-map-write.ts:16 (all four, store/commit/scoutDir from agent values, writes from readScout declaration, by "scout"). src/role-settings.ts no longer names the map tools (no grep match for map_read there).
- Package importers now: context-launcher.ts:23, core-scouts.ts:10, execution-plan.ts:9, feature-planner.ts:20, feature-render.ts:10, pi/map-tools.ts:9; tests context-launcher.test.ts:6, scout-runner.test.ts:6, pi/map-tools.test.ts:5.
(explored at 6315923bf060145f1319ffaeb0edeb6c8af83255)
(explored at 6315923bf060145f1319ffaeb0edeb6c8af83255)
