export function SectionPlaceholder({ note }: { note: string }) {
  return (
    <div className="flex flex-1 items-center justify-center rounded-lg border border-dashed bg-card/40 p-10">
      <p className="max-w-sm text-center text-sm text-muted-foreground">{note}</p>
    </div>
  );
}
