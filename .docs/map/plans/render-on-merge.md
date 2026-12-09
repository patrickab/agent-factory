# map/plans/render-on-merge — Where merges into a target complete, after_land, commit helpers, decisions-file precedent

- [0v4] Render-on-merge feature no longer exists: no src/feature-render.ts, no `renderDocs`, `renderFailuresOf`, `render-failures` or `render` input anywhere in src/*.ts (grep). Not registered in src/features.ts. Notices: pendingNotices (src/notify.ts:207) iterates FEATURES with `notices` (:246); notifier calls it at src/pi/notifier.ts:267.
(explored at cd9c0b40f19f2dbdd9d161f32a480dcc2445d319)
- [mlx] mergeTask (src/merge.ts:418) is the target-moving path; callers: ops.ts:230 (standalone task), wave-review.ts:316 (wave merge), feature-plans.ts:145 (plan landing). No `render` input/step exists in merge.ts. Move: MOVE_TARGET_SCRIPT (merge.ts:56) under flock (:308). hooks.after_land fires only in plan landing (feature-plans.ts:150-152) via startLandHook (land-hook.ts:52). Pre-landing decisions commit: commitDecisionsFile (decisions-file.ts:27) at feature-plans.ts:130.
(explored at cd9c0b40f19f2dbdd9d161f32a480dcc2445d319)
