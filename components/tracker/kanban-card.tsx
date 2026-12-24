"use client";

import { useDraggable } from "@dnd-kit/core";
import { CSS } from "@dnd-kit/utilities";
import { MoreHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ExecutionModeBadge } from "@/components/ui/status-badge";
import { cn } from "@/lib/utils";
import { canCancel, type TrackerItem } from "./types";

function scoreTone(score: number | null) {
  if (score == null) return "text-muted-foreground";
  if (score >= 80) return "text-success-text";
  if (score >= 60) return "text-foreground";
  if (score >= 40) return "text-warning-text";
  return "text-destructive-text";
}

export function KanbanCard({
  item,
  onOpen,
  onCancel,
}: {
  item: TrackerItem;
  onOpen: () => void;
  onCancel: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: item.applicationId, data: item });

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform) }}
      className={cn(
        "group rounded-md border border-border bg-card p-3 text-left shadow-xs transition-shadow hover:shadow-md",
        isDragging && "z-10 opacity-60",
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <button
          type="button"
          onClick={onOpen}
          className="min-w-0 flex-1 cursor-grab text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing"
          {...attributes}
          {...listeners}
        >
          <p className="truncate text-sm font-medium">{item.title}</p>
          <p className="truncate text-xs text-muted-foreground">{item.company}</p>
        </button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" className="h-6 w-6 shrink-0 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100" aria-label="Application actions">
              <MoreHorizontal className="h-3.5 w-3.5" aria-hidden />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={onOpen}>View details</DropdownMenuItem>
            {canCancel(item.state) && (
              <DropdownMenuItem destructive onSelect={onCancel}>
                Cancel application
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <div className="mt-2.5 flex items-center justify-between gap-2">
        <span className={cn("text-xs font-semibold tabular-nums", scoreTone(item.matchScore))}>
          {item.matchScore != null ? `${item.matchScore}% match` : "Not yet scored"}
        </span>
        {item.executionMode && <ExecutionModeBadge mode={item.executionMode} />}
      </div>
    </div>
  );
}
