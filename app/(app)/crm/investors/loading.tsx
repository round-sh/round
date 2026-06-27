import { SkeletonPageHeader, SkeletonTable } from "@/components/skeletons";

export default function InvestorsLoading() {
  return (
    <>
      <SkeletonPageHeader actions={3} />
      <SkeletonTable rows={8} cols={6} />
    </>
  );
}
