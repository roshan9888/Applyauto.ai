"use client";

import {
  DndContext,
  type DragEndEvent,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { useState } from "react";
import { toast } from "@/components/ui/sonner";
import { useApiFetch } from "@/components/demo/use-api-fetch";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { KanbanColumn } from "./kanban-column";
import { KANBAN_COLUMNS, columnForState, type KanbanColumnKey, type TrackerItem } from "./types";

/** Only a drop onto the Cancelled column triggers a real action directly (it's the one safe, always-legal, destructive-but-confirmed edge). Every other column drop just opens Review Center — dragging never grants approval or submission. */
export function KanbanBoard({
  items,
  onOpen,
  onChanged,
}: {
  items: TrackerItem[];
  onOpen: (item: TrackerItem) => void;
  onChanged: () => void;
}) {
  const apiFetch = useApiFetch();
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor));
  const [pendingCancel, setPendingCancel] = useState<TrackerItem | null>(null);
  const [cancelling, setCancelling] = useState(false);

  const grouped = new Map<KanbanColumnKey, TrackerItem[]>(KANBAN_COLUMNS.map((c) => [c.key, []]));
  for (const item of items) grouped.get(columnForState(item.state))?.push(item);

  function handleDragEnd(event: DragEndEvent) {
    const targetColumn = event.over?.id as KanbanColumnKey | undefined;
    if (!targetColumn) return;
    const item = items.find((i) => i.applicationId === event.active.id);
    if (!item) return;
    const currentColumn = columnForState(item.state);
    if (targetColumn === currentColumn) return;

    if (targetColumn === "cancelled") {
      setPendingCancel(item);
      return;
    }
    // Any other column implies approve/execute/reconcile — never silent. Snap back and send the candidate to the guarded flow instead.
    toast.info("Drag doesn't approve or submit anything", { description: "Open Review Center to move this application forward safely." });
    onOpen(item);
  }

  async function confirmCancel() {
    if (!pendingCancel) return;
    setCancelling(true);
    try {
      const res = await apiFetch(`/api/jobs/${pendingCancel.jobId}/cancel`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ reason: "Cancelled from the Application Tracker kanban board." }) });
      if (!res.ok) throw new Error("Could not cancel this application.");
      toast.success("Application cancelled");
      onChanged();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not cancel this application.");
    } finally {
      setCancelling(false);
      setPendingCancel(null);
    }
  }

  return (
    <>
      <DndContext sensors={sensors} onDragEnd={handleDragEnd}>
        <div className="flex gap-3 overflow-x-auto pb-2">
          {KANBAN_COLUMNS.map((col) => (
            <KanbanColumn key={col.key} columnKey={col.key} label={col.label} items={grouped.get(col.key) ?? []} onOpen={onOpen} onCancel={setPendingCancel} />
          ))}
        </div>
      </DndContext>
      <ConfirmDialog
        open={pendingCancel != null}
        onOpenChange={(open) => !open && setPendingCancel(null)}
        title="Cancel this application?"
        description={pendingCancel ? `"${pendingCancel.title}" at ${pendingCancel.company} will be marked cancelled. This revokes any unused approval and cannot be undone from here.` : ""}
        confirmLabel="Cancel application"
        destructive
        busy={cancelling}
        onConfirm={confirmCancel}
      />
    </>
  );
}
