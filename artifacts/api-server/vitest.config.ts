import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Run in Node (server-side), not jsdom
    environment: "node",
    // Allow real async/await with no fakeTimers
    // Each test file gets its own isolated environment
    pool: "forks",
    // Extend timeout for concurrency/integration tests
    testTimeout: 30_000,
    // Only include files under src/__tests__ to avoid accidentally running build artefacts
    include: ["src/__tests__/**/*.test.ts"],
  },
  // Resolve workspace packages the same way ts-node / tsx does
  resolve: {
    conditions: ["import", "module", "default"],
  },
});
