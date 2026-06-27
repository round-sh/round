const RAW_ENDPOINT = "/api/files/raw";

/**
 * Renders a workspace PDF via the browser's built-in PDF viewer (Chromium's
 * pdfium in the Electron shell and in Chrome/Safari/Firefox). Bytes are
 * streamed from the safe raw-file route, same as images. Fills whatever
 * height the flex parent grants — the page sizes it to the remaining
 * viewport, so the only scrollbar is the document's own.
 */
export function PdfPreview({ relPath }: { relPath: string }) {
  // navpanes=0 starts with the thumbnail sidebar collapsed so the document
  // gets the full pane; the toolbar toggle still opens it on demand.
  const src = `${RAW_ENDPOINT}?path=${encodeURIComponent(relPath)}#view=FitH&navpanes=0`;
  const name = relPath.split("/").pop() ?? relPath;

  return (
    <div className="flex min-h-0 flex-1 overflow-hidden rounded-md border border-border bg-card">
      <iframe src={src} title={name} className="h-full w-full" />
    </div>
  );
}
