/**
 * Post-codegen patch: comments out entries in lib/api-zod/src/generated/types/index.ts
 * that are already exported from api.ts as zod schemas (same name, duplicate export conflict).
 *
 * Root cause: orval generates the same type names in both:
 *   - lib/api-zod/src/generated/api.ts       (as zod schema constants)
 *   - lib/api-zod/src/generated/types/*.ts   (as TypeScript types)
 * Both are re-exported from lib/api-zod/src/index.ts via "export *", causing TS2308.
 *
 * Solution: after codegen, scan api.ts for exported const names that end in "Body",
 * then comment out matching "export * from './...Body'" lines in types/index.ts.
 */

import { readFileSync, writeFileSync } from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..", "..");

const apiTs = path.resolve(root, "lib/api-zod/src/generated/api.ts");
const typesIndex = path.resolve(root, "lib/api-zod/src/generated/types/index.ts");

// Find all exported const names from api.ts
const apiContent = readFileSync(apiTs, "utf8");
const exportedNames = new Set(
  [...apiContent.matchAll(/^export const (\w+)/gm)].map((m) => m[1])
);

// Patch types/index.ts
let typesContent = readFileSync(typesIndex, "utf8");
let patched = 0;

typesContent = typesContent.replace(
  /^export \* from '\.\/([^']+)';/gm,
  (line, moduleName) => {
    // Convert camelCase module name to PascalCase exported name
    const exportedName = moduleName.charAt(0).toUpperCase() + moduleName.slice(1);
    if (exportedNames.has(exportedName)) {
      patched++;
      return `// ${exportedName} — already exported from api.ts as zod schema`;
    }
    return line;
  }
);

writeFileSync(typesIndex, typesContent, "utf8");
console.log(`fix-zod-duplicates: patched ${patched} duplicate export(s) in types/index.ts`);
