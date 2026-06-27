import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

/**
 * New tests are Vitest specs named `*.spec.ts`. The legacy golden suites are
 * standalone `*.test.ts` tsx scripts (assert-based, run directly) — they're NOT
 * collected here (different glob) and instead run through test/legacy-suites.spec.ts
 * so `pnpm test` is a single entry point that covers both.
 */
export default defineConfig({
  resolve: {
    // Mirror tsconfig's "@/*" → "./*" path mapping so specs can import via "@/".
    alias: { "@": fileURLToPath(new URL(".", import.meta.url)) },
  },
  test: {
    include: ["**/*.spec.ts", "**/*.spec.tsx"],
    exclude: ["node_modules/**", ".next/**", "dist-electron/**", "release/**", "workspaces/**"],
    // Default to node (the db specs); component specs opt into jsdom per-file
    // with `// @vitest-environment jsdom`.
    environment: "node",
    setupFiles: ["./test/support/setup-dom.ts"],
    // The legacy wrapper spawns tsx subprocesses; give it room.
    testTimeout: 60_000,
  },
});
