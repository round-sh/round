import { SkeletonBoard, SkeletonStatGrid } from "@/components/skeletons";

export default function PipelineLoading() {
  return (
    <>
      {/* Command center strip */}
      <SkeletonStatGrid count={4} />
      {/* Kanban board */}
      <SkeletonBoard columns={5} cards={3} />
    </>
  );
}
