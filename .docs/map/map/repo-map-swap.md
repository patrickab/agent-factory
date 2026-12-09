# map/map/repo-map-swap — Factory side of replacing src/repo-map.ts by the repo-map package (~/git/repo-map ts/)

- [rh6] Package API (async, options objects; facts as at 55b8aff, package side not rechecked): readMap(store, repoDir, {root,paths,tip}) map-facts/read.ts:21; mapListing/renderMap/mapFacts sync; mapFactsOf :72; staleFacts :87; mapWrite({store,commit,path,text,description,id,root}) write.ts:28 (requires file:line cite, hex commit); mapRetire :65; mapMove :83; repoStoreName git.ts:105; staleOfRepository(dir) plugin.ts:27. Factory side: the swap is done, src/repo-map.ts is gone; importers are listed in the sbm fact.
(explored at 6315923bf060145f1319ffaeb0edeb6c8af83255)
(explored at 6315923bf060145f1319ffaeb0edeb6c8af83255)
