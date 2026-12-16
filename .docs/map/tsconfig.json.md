# `tsconfig.json`

Strict noEmit TypeScript config over src/ and scripts/, Bun types, .ts imports allowed.

Used by `bun run types` (tsc --noEmit), the factory's type gate. Module Preserve, bundler resolution, allowImportingTsExtensions.

Consumes:
- src/**/*.ts
- scripts/**/*.ts
- @types/bun

Provides:
- The type-check scope of the types gate

## Directory

- [`.`](../module-map.md)
