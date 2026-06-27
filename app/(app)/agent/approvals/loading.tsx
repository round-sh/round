import { SkeletonList, SkeletonPageHeader } from "@/components/skeletons";

export default function ApprovalsLoading() {
  return (
    <>
      <SkeletonPageHeader actions={1} />
      {/* Pending proposal cards */}
      <SkeletonList rows={5} height="h-28" />
    </>
  );
}
