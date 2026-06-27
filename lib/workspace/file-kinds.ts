// Pure, side-effect-free file-kind helpers shared by server code, the image
// route handler, and the client preview panel. Kept out of `files.ts` because
// that module is `"use server"` (which only permits async exports).

// Raster + vector formats a browser <img> can render natively.
const IMAGE_EXTENSIONS = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
  ".bmp",
  ".ico",
  ".svg",
  ".avif",
]);

const MARKDOWN_EXTENSIONS = new Set([".md", ".mdx", ".markdown"]);

function extOf(name: string): string {
  const base = name.split("/").pop() ?? "";
  const dot = base.lastIndexOf(".");
  if (dot <= 0) return "";
  return base.slice(dot).toLowerCase();
}

/** True when the file name has an extension the browser can render as an image. */
export function isImageExt(name: string): boolean {
  return IMAGE_EXTENSIONS.has(extOf(name));
}

/** True for Markdown source files (drives the Preview/Markdown toggle). */
export function isMarkdownExt(name: string): boolean {
  return MARKDOWN_EXTENSIONS.has(extOf(name));
}

/** True for PDF documents (rendered via the browser's native PDF viewer). */
export function isPdfExt(name: string): boolean {
  return extOf(name) === ".pdf";
}

/** True when the raw byte route is allowed to serve this file (images + PDFs). */
export function isRawPreviewExt(name: string): boolean {
  return isImageExt(name) || isPdfExt(name);
}

const LANGUAGE_BY_EXT: Record<string, string> = {
  ts: "typescript",
  tsx: "typescript",
  cts: "typescript",
  mts: "typescript",
  js: "javascript",
  jsx: "javascript",
  cjs: "javascript",
  mjs: "javascript",
  json: "json",
  jsonl: "json",
  md: "markdown",
  mdx: "markdown",
  markdown: "markdown",
  yml: "yaml",
  yaml: "yaml",
  toml: "ini",
  ini: "ini",
  css: "css",
  scss: "scss",
  html: "html",
  htm: "html",
  xml: "xml",
  svg: "xml",
  sql: "sql",
  sh: "shell",
  bash: "shell",
  zsh: "shell",
  py: "python",
  rb: "ruby",
  go: "go",
  rs: "rust",
  java: "java",
  kt: "kotlin",
  swift: "swift",
  c: "c",
  h: "c",
  cpp: "cpp",
  hpp: "cpp",
  txt: "plaintext",
  env: "ini",
  gitignore: "plaintext",
  dockerfile: "dockerfile",
};

/** Map a workspace-relative path to a Monaco language id. */
export function languageFor(relPath: string): string {
  const base = relPath.split("/").pop() ?? "";
  const lower = base.toLowerCase();
  if (lower === "dockerfile") return "dockerfile";
  const dot = base.lastIndexOf(".");
  if (dot < 0 || dot === base.length - 1) return "plaintext";
  const ext = base.slice(dot + 1).toLowerCase();
  return LANGUAGE_BY_EXT[ext] ?? "plaintext";
}

/** Best-effort MIME type for serving a raw preview file by extension. */
export function rawMimeType(name: string): string {
  switch (extOf(name)) {
    case ".pdf":
      return "application/pdf";
    case ".png":
      return "image/png";
    case ".jpg":
    case ".jpeg":
      return "image/jpeg";
    case ".gif":
      return "image/gif";
    case ".webp":
      return "image/webp";
    case ".bmp":
      return "image/bmp";
    case ".ico":
      return "image/x-icon";
    case ".svg":
      return "image/svg+xml";
    case ".avif":
      return "image/avif";
    default:
      return "application/octet-stream";
  }
}
