import { existsSync, readFileSync, statSync } from "node:fs";

import { isRawPreviewExt, rawMimeType } from "@/lib/workspace/file-kinds";
import { resolveInsideRoot } from "@/lib/workspace/safe-path";

export const dynamic = "force-dynamic";

// Hard ceiling so a pathological file can't exhaust memory. Files above this
// are refused rather than streamed.
const MAX_RAW_BYTES = 50 * 1024 * 1024;

/**
 * Serve raw bytes for a workspace-relative path. Used as the `src` for the
 * file preview panel's image view and the PDF iframe. Restricted to image/PDF
 * extensions and to paths that resolve inside the active workspace root.
 */
export async function GET(request: Request): Promise<Response> {
  const { searchParams } = new URL(request.url);
  const relPath = searchParams.get("path");
  if (!relPath) {
    return new Response("Missing path", { status: 400 });
  }
  if (!isRawPreviewExt(relPath)) {
    return new Response("Unsupported file type", { status: 415 });
  }
  const resolved = resolveInsideRoot(relPath);
  if (!resolved) {
    return new Response("Invalid path", { status: 400 });
  }
  const { abs } = resolved;
  if (!existsSync(abs)) {
    return new Response("Not found", { status: 404 });
  }
  let stat;
  try {
    stat = statSync(abs);
  } catch {
    return new Response("Not found", { status: 404 });
  }
  if (!stat.isFile()) {
    return new Response("Not a file", { status: 404 });
  }
  if (stat.size > MAX_RAW_BYTES) {
    return new Response("File too large", { status: 413 });
  }
  try {
    const bytes = readFileSync(abs);
    return new Response(new Uint8Array(bytes), {
      status: 200,
      headers: {
        "Content-Type": rawMimeType(relPath),
        "Content-Length": String(stat.size),
        "Content-Disposition": "inline",
        "Cache-Control": "no-store",
      },
    });
  } catch {
    return new Response("Failed to read file", { status: 500 });
  }
}
