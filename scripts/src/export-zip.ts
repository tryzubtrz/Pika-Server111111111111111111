/**
 * Export the PikaDrop workspace as a ZIP archive.
 *
 * Excludes: node_modules, .git, dist, *.map files, .local/
 *
 * Run: pnpm --filter @workspace/scripts run export-zip
 */

import { spawnSync } from "node:child_process";
import path from "node:path";
import fs from "node:fs";

const workspace = path.resolve(import.meta.dirname, "../..");
const outputPath = path.join(workspace, "pikadrop-export.zip");

if (fs.existsSync(outputPath)) {
  fs.unlinkSync(outputPath);
  console.log("Removed existing pikadrop-export.zip");
}

console.log("Creating pikadrop-export.zip ...");
console.log(`  Workspace: ${workspace}`);

// Use find to enumerate files (skipping excluded dirs at the prune level,
// which is much faster than zip's own -x glob matching over millions of files)
const findAndZip = [
  "find", ".",
  "-path", "*/node_modules", "-prune", "-o",
  "-path", "*/.git",         "-prune", "-o",
  "-path", "*/dist",         "-prune", "-o",
  "-path", "./.local",       "-prune", "-o",
  "-name", "*.map",          "-prune", "-o",
  "-name", "pikadrop-export.zip", "-prune", "-o",
  "-type", "f", "-print",
  "|", "zip", outputPath, "-@",
].join(" ");

const result = spawnSync("bash", ["-c", findAndZip], {
  cwd: workspace,
  stdio: "inherit",
});

if (result.status !== 0) {
  console.error("ZIP creation failed with exit code", result.status);
  process.exit(result.status ?? 1);
}

const stat = fs.statSync(outputPath);
const sizeMb = (stat.size / 1024 / 1024).toFixed(1);

console.log(`\nDone!  pikadrop-export.zip  (${sizeMb} MB)`);
console.log(`Path: ${outputPath}`);
