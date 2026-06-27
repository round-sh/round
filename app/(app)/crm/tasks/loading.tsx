import { SkeletonBoard, SkeletonStatGrid } from "@/components/skeletons";

export default function TasksLoading() {
  return (
    <>
      {/* Raise header strip */}
      <SkeletonStatGrid count={4} />
      {/* Urgency lanes */}
      <SkeletonBoard columns={5} cards={3} />
    </>
  );
}
