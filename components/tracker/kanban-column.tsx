"use client";

import { useDroppable } from "@dnd-kit/core";
import { cn } from "@/lib/utils";
import { KanbanCard } from "./kanban-card";
import type { KanbanColumnKey, TrackerItem } from "./types";

export function KanbanColumn({
  columnKey,
  label,
  items,
  onOpen,
  onCancel,
}: {
  columnKey: KanbanColumnKey;
  label: string;
  items: TrackerItem[];
  onOpen: (item: TrackerItem) => void;
  onCancel: (item: TrackerItem) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: columnKey });

  return (
    <div className="flex w-72 shrink-0 flex-col rounded-lg border border-border bg-muted/30">
      <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2.5">
        <p className="text-xs font-semibold text-foreground">{label}</p>
        <span className="rounded-full bg-muted px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-muted-foreground">{items.length}</span>
      </div>
      <div ref={setNodeRef} className={cn("flex-1 space-y-2 overflow-y-auto p-2", isOver && "bg-primary/5")} style={{ minHeight: 120, maxHeight: "calc(100vh - 320px)" }}>
        {items.length === 0 ? (
          <p className="px-2 py-6 text-center text-xs text-muted-foreground">No applications</p>
        ) : (
          items.map((item) => <KanbanCard key={item.applicationId} item={item} onOpen={() => onOpen(item)} onCancel={() => onCancel(item)} />)
        )}
      </div>
    </div>
  );
}
