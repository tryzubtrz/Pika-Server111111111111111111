---
name: Orval zod duplicates
description: Orval generates the same type names in both api.ts (zod schemas) and types/*.ts (TS types), causing TS2308 duplicate export errors when both are re-exported via export *.
---

## The rule
After every `pnpm --filter @workspace/api-spec run codegen`, the script `lib/api-spec/fix-zod-duplicates.mjs` automatically patches `lib/api-zod/src/generated/types/index.ts` by commenting out entries whose PascalCase name matches an `export const` in api.ts.

**Why:** orval generates `export const PatchConstructorModuleBody = zod.object(...)` in api.ts AND `export type PatchConstructorModuleBody = {...}` in types/patchConstructorModuleBody.ts. Both are re-exported from lib/api-zod/src/index.ts via `export *`, causing TS2308.

**How to apply:** The codegen script in package.json already includes the fix step:
```
"codegen": "orval --config ./orval.config.ts && node ./fix-zod-duplicates.mjs && pnpm -w run typecheck:libs"
```
Never run orval directly without this fix step. If you add new OpenAPI request body schemas, expect new duplicates to be auto-patched.
