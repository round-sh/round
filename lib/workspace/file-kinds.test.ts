import assert from "node:assert/strict";

import {
  isImageExt,
  isMarkdownExt,
  isPdfExt,
  isRawPreviewExt,
  languageFor,
  rawMimeType,
} from "./file-kinds";

/**
 * Unit tests for the pure file-kind helpers that drive the preview panel.
 * Run with: pnpm tsx lib/workspace/file-kinds.test.ts
 */
let passed = 0;
function check(actual: unknown, expected: unknown, label: string) {
  assert.deepEqual(actual, expected, label);
  passed += 1;
}

// isImageExt
check(isImageExt("logo.png"), true, "png is image");
check(isImageExt("a/b/photo.JPG"), true, "uppercase ext via path");
check(isImageExt("icon.svg"), true, "svg is image");
check(isImageExt("notes.md"), false, "md is not image");
check(isImageExt("Dockerfile"), false, "no-ext is not image");
check(isImageExt(".gitignore"), false, "dotfile is not image");

// isMarkdownExt
check(isMarkdownExt("README.md"), true, "md is markdown");
check(isMarkdownExt("doc.mdx"), true, "mdx is markdown");
check(isMarkdownExt("CHANGES.markdown"), true, "markdown ext");
check(isMarkdownExt("script.ts"), false, "ts is not markdown");

// languageFor
check(languageFor("a/b/app.tsx"), "typescript", "tsx -> typescript");
check(languageFor("data.json"), "json", "json -> json");
check(languageFor("notes.md"), "markdown", "md -> markdown");
check(languageFor("Dockerfile"), "dockerfile", "Dockerfile by name");
check(languageFor("noext"), "plaintext", "no ext -> plaintext");
check(languageFor("weird.unknownext"), "plaintext", "unknown -> plaintext");

// isPdfExt / isRawPreviewExt
check(isPdfExt("deck.pdf"), true, "pdf is pdf");
check(isPdfExt("a/b/Deck.PDF"), true, "uppercase pdf via path");
check(isPdfExt("deck.pdf.txt"), false, "txt is not pdf");
check(isRawPreviewExt("logo.png"), true, "image is raw-previewable");
check(isRawPreviewExt("deck.pdf"), true, "pdf is raw-previewable");
check(isRawPreviewExt("notes.md"), false, "md is not raw-previewable");

// rawMimeType
check(rawMimeType("a.png"), "image/png", "png mime");
check(rawMimeType("a.svg"), "image/svg+xml", "svg mime");
check(rawMimeType("a.pdf"), "application/pdf", "pdf mime");
check(rawMimeType("a.unknown"), "application/octet-stream", "fallback mime");

console.log(`file-kinds: ${passed} assertions passed`);
