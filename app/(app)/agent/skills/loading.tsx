import { SkeletonList, SkeletonStatGrid } from "@/components/skeletons";

export default function SkillsLoading() {
  return (
    <div className="flex flex-col gap-3">
      {/* Header strip figures */}
      <SkeletonStatGrid count={4} />
      {/* Skills + subagents section cards */}
      <SkeletonList rows={4} height="h-28" />
    </div>
  );
}
