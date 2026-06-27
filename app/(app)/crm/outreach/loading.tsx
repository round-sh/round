import { SkeletonDetailRail, SkeletonList, SkeletonStatGrid } from "@/components/skeletons";

export default function OutreachLoading() {
  return (
    <>
      {/* Raise header strip */}
      <SkeletonStatGrid count={3} />
      {/* Worklist + draft preview split */}
      <div className="grid grid-cols-1 gap-4 @3xl/panel:grid-cols-[1fr_360px]">
        <SkeletonList rows={5} />
        <SkeletonDetailRail />
      </div>
    </>
  );
}
