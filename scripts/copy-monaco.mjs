#!/usr/bin/env node
/**
 * Copy Monaco's pre-built AMD bundle from node_modules into public/monaco/vs so
 * the editor can load fully offline inside packaged Electron (no CDN). Runs as
 * predev/prebuild/postinstall. Skips work if the destination is already current
 * (by comparing the source loader.js mtime).
 */
import { cpSync, existsSync, mkdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url)) + "/..";
const src = join(root, "node_modules/monaco-editor/min/vs");
const dest = join(root, "public/monaco/vs");

if (!existsSync(src)) {
  console.warn("[copy-monaco] monaco-editor not installed; skipping.");
  process.exit(0);
}

const srcLoader = join(src, "loader.js");
const destLoader = join(dest, "loader.js");

if (existsSync(destLoader)) {
  try {
    const a = statSync(srcLoader).mtimeMs;
    const b = statSync(destLoader).mtimeMs;
    if (b >= a) {
      process.exit(0);
    }
  } catch {
    /* fall through to copy */
  }
}

mkdirSync(dirname(dest), { recursive: true });
cpSync(src, dest, { recursive: true });
console.log(`[copy-monaco] copied ${src} -> ${dest}`);
