import { Skeleton } from "@/components/ui/skeleton";

export default function FilesLoading() {
  // The file tree lives in the persistent sidebar; the content pane is the
  // document/preview, so the skeleton is a single tall band that fills the panel.
  return <Skeleton className="min-h-64 w-full flex-1 rounded-md border bg-card/40" />;
}
