import { SkeletonList, SkeletonPageHeader } from "@/components/skeletons";

export default function ConnectorsLoading() {
  return (
    <>
      <SkeletonPageHeader actions={1} />
      {/* Connector status rows */}
      <SkeletonList rows={4} height="h-24" />
    </>
  );
}
