export type ResumeChange = { section: string; before: string; after: string };

/** Word/line-level visual distinction, not a character-diff library — dependency-free by design. */
export function ChangeDiffBlock({ change }: { change: ResumeChange }) {
  return (
    <div className="rounded-md border border-border p-3">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{change.section}</p>
      <p className="mt-2 text-sm text-muted-foreground line-through decoration-destructive/40">{change.before}</p>
      <p className="mt-1.5 rounded bg-success/10 px-2 py-1 text-sm text-foreground">{change.after}</p>
    </div>
  );
}
