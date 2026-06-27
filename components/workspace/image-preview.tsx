const RAW_ENDPOINT = "/api/files/raw";

/**
 * Renders a workspace image on a subtle checkerboard-free card surface with
 * generous padding. Bytes are streamed from the safe raw-file route rather than
 * inlined as a data URL.
 */
export function ImagePreview({ relPath }: { relPath: string }) {
  const src = `${RAW_ENDPOINT}?path=${encodeURIComponent(relPath)}`;
  const name = relPath.split("/").pop() ?? relPath;

  return (
    <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto rounded-md border border-border bg-card p-6">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt={name}
        className="max-h-full max-w-full rounded-md object-contain shadow-sm"
      />
    </div>
  );
}
