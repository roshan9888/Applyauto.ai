"use client";

import { Kanban, Table2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";

export type TrackerView = "kanban" | "table";

export function TrackerToolbar({
  search,
  onSearchChange,
  sort,
  onSortChange,
  view,
  onViewChange,
}: {
  search: string;
  onSearchChange: (v: string) => void;
  sort: string;
  onSortChange: (v: string) => void;
  view: TrackerView;
  onViewChange: (v: TrackerView) => void;
}) {
  return (
    <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex flex-1 flex-col gap-2 sm:flex-row">
        <Input placeholder="Search company or title…" value={search} onChange={(e) => onSearchChange(e.target.value)} className="sm:max-w-xs" aria-label="Search applications" />
        {view === "table" && (
          <Select value={sort} onValueChange={onSortChange}>
            <SelectTrigger className="sm:w-48">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="updatedAt">Last activity</SelectItem>
              <SelectItem value="createdAt">Date prepared</SelectItem>
              <SelectItem value="matchScore">Match score</SelectItem>
            </SelectContent>
          </Select>
        )}
      </div>
      <div className="inline-flex rounded-md border border-border p-0.5">
        <Button variant="ghost" size="sm" className={cn("gap-1.5", view === "kanban" && "bg-muted")} onClick={() => onViewChange("kanban")} aria-pressed={view === "kanban"}>
          <Kanban className="h-3.5 w-3.5" aria-hidden />
          Kanban
        </Button>
        <Button variant="ghost" size="sm" className={cn("gap-1.5", view === "table" && "bg-muted")} onClick={() => onViewChange("table")} aria-pressed={view === "table"}>
          <Table2 className="h-3.5 w-3.5" aria-hidden />
          Table
        </Button>
      </div>
    </div>
  );
}
