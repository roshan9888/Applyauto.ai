import type { ResumeChange } from "./change-diff";

type Segment = { type: "text"; value: string } | { type: "highlight"; value: string; original: string };

function buildSegments(text: string, changes: ResumeChange[]): Segment[] {
  let segments: Segment[] = [{ type: "text", value: text }];
  for (const change of changes) {
    const next: Segment[] = [];
    for (const seg of segments) {
      if (seg.type === "text" && change.before && seg.value.includes(change.before)) {
        const idx = seg.value.indexOf(change.before);
        const before = seg.value.slice(0, idx);
        const after = seg.value.slice(idx + change.before.length);
        if (before) next.push({ type: "text", value: before });
        next.push({ type: "highlight", value: change.after, original: change.before });
        if (after) next.push({ type: "text", value: after });
      } else {
        next.push(seg);
      }
    }
    segments = next;
  }
  return segments;
}

/** Renders resumeText with each matched ResumeChange.before substring swapped for a highlighted .after span. Best-effort — the authoritative diff is always the explicit change list rendered alongside this. */
export function HighlightedResumeText({ text, changes }: { text: string; changes: ResumeChange[] }) {
  const segments = buildSegments(text, changes);
  return (
    <p className="whitespace-pre-wrap text-sm leading-relaxed text-foreground">
      {segments.map((seg, i) =>
        seg.type === "highlight" ? (
          <mark key={i} title={`Originally: ${seg.original}`} className="rounded bg-success/15 px-0.5 text-foreground no-underline">
            {seg.value}
          </mark>
        ) : (
          <span key={i}>{seg.value}</span>
        ),
      )}
    </p>
  );
}
