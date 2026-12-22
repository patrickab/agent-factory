# `package.json`

Package manifest: exports core/answers/answer-samples, `factory` bin, scripts, Pi extension entry, pinned deps.

Private ESM package agent-factory. exports: "." -> src/core.ts, ./answers, ./answer-samples (the outside contract). bin factory -> src/cli.ts. scripts: test, scenarios, promote/rollback/release-status (src/release.ts), types (tsc --noEmit). `pi.extensions` loads src/pi/index.ts. memory-store and repo-map are github deps pinned by commit (memory-store also in overrides); harness-bridge is pinned by commit as a git+ssh dependency.

Consumes:
- src/core.ts
- src/answers.ts
- src/answer-samples.ts
- src/cli.ts
- src/release.ts
- src/pi/index.ts

Provides:
- Package entry points for clients (gigachad-bot)
- The `factory` binary
- Script names used by gates and docs

Invariants:
- Coders never touch manifests or lockfiles unless their task names them: a dependency change is named, not made
- The repo-map pin must include the `affectedTests` export that scripts/changed-tests.ts uses (contract repo-map-affected-tests)
- harness-bridge is a private GitHub repo: the `github:` form 404s on the tarball API, so it is pinned as `git+ssh://git@github.com/patrickab/harness-bridge.git#<commit>`
- The harness-bridge pin must carry run hooks and `RoleRunInput.hooks` (contract thread-coders) and the place resolver: `resolvePlace`, `RoleRunInput.places`, `piAgentDir`, plus the package-root exports `defaultBranch`, `defaultBranchCommit`, `findProjectPlaceFile`, `readCommittedFile` (commit b253773 on branch `places`; src/base/settings.ts needs `defaultBranch`)
- package.json and bun.lock carry the same harness-bridge commit

## Directory

- [`.`](../module-map.md)
