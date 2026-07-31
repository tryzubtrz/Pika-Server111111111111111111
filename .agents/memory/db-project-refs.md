---
name: DB project references rebuild
description: @workspace/db uses TypeScript composite project references; dependent packages read from dist/, not src/ directly.
---

## The rule
After editing any file in `lib/db/src/` (schema changes, new columns, new tables), run:
```
cd lib/db && npx tsc --build
```
before running typecheck on `artifacts/api-server` or any other package that references `@workspace/db`.

**Why:** api-server's tsconfig.json references `../../lib/db` via project references. TypeScript reads the compiled `.d.ts` files from `lib/db/dist/`, not the source TypeScript. Without rebuilding, new columns/tables show as "does not exist" in typecheck.

**How to apply:** Whenever you edit `lib/db/src/schema/*.ts`, add a `cd lib/db && npx tsc --build` step before typechecking downstream packages. Also run `pnpm --filter @workspace/db run push` to apply schema to the DB.
