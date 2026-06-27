import { SkeletonBand, SkeletonStatGrid } from "@/components/skeletons";

export default function OverviewLoading() {
  return (
    <>
      {/* Raise headline */}
      <SkeletonBand height="h-24" />
      {/* Needs you today */}
      <SkeletonBand height="h-40" />
      {/* Agent is waiting */}
      <SkeletonBand height="h-24" />
      {/* How the raise is filling */}
      <SkeletonStatGrid count={4} />
    </>
  );
}
