import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Native / server-only modules — keep them out of the server bundle so
  // Turbopack require()s them at runtime instead of parsing+bundling them on
  // every cold compile. node-pty is native (the local terminal PTY); ws backs
  // the terminal socket. The rest are large pure-JS server-only libs reached by
  // the landing route's graph (drizzle ~16M, anthropic ~9.5M, iso-git ~4.7M) —
  // bundling them was the bulk of the slow first-load compile.
  serverExternalPackages: [
    "better-sqlite3",
    "node-pty",
    "ws",
    "drizzle-orm",
    "isomorphic-git",
    "@anthropic-ai/sdk",
    "exa-js",
  ],
  // Emit a self-contained server (.next/standalone/server.js) that the Electron
  // shell spawns as a child process. Harmless for the plain web workflow.
  output: "standalone",
  experimental: {
    // Rewrite barrel imports to deep imports so a route only compiles the
    // submodules it actually uses. The big one is `radix-ui` (the unified
    // package) — `import { Popover } from "radix-ui"` otherwise forces the
    // whole package through Turbopack on the first route's client compile,
    // which was the bulk of the 10s cold-load. motion/lucide/recharts likewise.
    optimizePackageImports: ["radix-ui", "motion", "lucide-react", "recharts"],
  },
};

export default nextConfig;
