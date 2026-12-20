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
- Coders never touch manifests or lockfiles: a dependency change is named, not made
- The repo-map pin must include the `affectedTests` export that scripts/changed-tests.ts uses (contract repo-map-affected-tests)
- harness-bridge is a private GitHub repo: the `github:` form 404s on the tarball API, so it is pinned as `git+ssh://git@github.com/patrickab/harness-bridge.git#<commit>`

## Directory

- [`.`](../module-map.md)
