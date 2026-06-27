import { SkeletonBand, SkeletonStatGrid } from "@/components/skeletons";

export default function Loading() {
  return (
    <>
      <SkeletonStatGrid count={4} />
      <SkeletonBand height="h-80" />
    </>
  );
}
