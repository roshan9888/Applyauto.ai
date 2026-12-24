"use client";

import { ListChecks } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { DataTable, DataTablePagination } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { useApiFetch } from "@/components/demo/use-api-fetch";
import { useDemoMode } from "@/components/demo/demo-mode-provider";
import { PageHeader } from "@/components/shell/page-header";
import { ApplicationDetailSheet } from "@/components/tracker/application-detail-sheet";
import { KanbanBoard } from "@/components/tracker/kanban-board";
import { trackerTableColumns } from "@/components/tracker/tracker-table-columns";
import { TrackerToolbar, type TrackerView } from "@/components/tracker/tracker-toolbar";
import type { TrackerItem } from "@/components/tracker/types";

const VIEW_KEY = "applypilot:applications-view";
const PAGE_SIZE = 20;

export default function ApplicationsPage() {
  const apiFetch = useApiFetch();
  const { resetCount } = useDemoMode();
  const [items, setItems] = useState<TrackerItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<TrackerView>("kanban");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState("updatedAt");
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<TrackerItem | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);

  useEffect(() => {
    const stored = window.localStorage.getItem(VIEW_KEY) as TrackerView | null;
    if (stored === "kanban" || stored === "table") setView(stored);
  }, []);
  useEffect(() => {
    window.localStorage.setItem(VIEW_KEY, view);
  }, [view]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      // Kanban needs every state bucket at once — one large unfiltered fetch is simpler and sufficient at this data scale than 9 parallel per-column requests.
      const res = await apiFetch("/api/tracker?pageSize=200&sort=updatedAt", { cache: "no-store" });
      if (!res.ok) throw new Error("Could not load applications.");
      const data = await res.json();
      setItems(data.items ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load applications.");
    } finally {
      setLoading(false);
    }
  }, [apiFetch]);

  useEffect(() => {
    load();
  }, [load, resetCount]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    let result = q ? items.filter((i) => i.title.toLowerCase().includes(q) || i.company.toLowerCase().includes(q)) : items;
    result = [...result].sort((a, b) => {
      if (sort === "matchScore") return (b.matchScore ?? -1) - (a.matchScore ?? -1);
      if (sort === "createdAt") return (b.preparedAt ?? "").localeCompare(a.preparedAt ?? "");
      return b.lastActivityAt.localeCompare(a.lastActivityAt);
    });
    return result;
  }, [items, search, sort]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const pageItems = filtered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);

  function openItem(item: TrackerItem) {
    setSelected(item);
    setSheetOpen(true);
  }

  if (error) {
    return (
      <div>
        <PageHeader title="Applications" />
        <ErrorState description={error} onRetry={load} />
      </div>
    );
  }

  const isEmpty = !loading && items.length === 0;

  return (
    <div>
      <PageHeader title="Applications" description="Every application's workflow state, from import through a simulated or synthetic-employer outcome." />

      {isEmpty ? (
        <EmptyState icon={ListChecks} title="No applications yet" description="Import a job from Job Workspace to start tracking its progress here." />
      ) : (
        <>
          <TrackerToolbar search={search} onSearchChange={(v) => { setSearch(v); setPage(0); }} sort={sort} onSortChange={setSort} view={view} onViewChange={setView} />

          {view === "kanban" ? (
            loading ? (
              <div className="flex gap-3 overflow-x-auto">
                {Array.from({ length: 5 }).map((_, i) => (
                  <div key={i} className="h-80 w-72 shrink-0 animate-pulse rounded-lg border border-border bg-muted/40" />
                ))}
              </div>
            ) : (
              <KanbanBoard items={filtered} onOpen={openItem} onChanged={load} />
            )
          ) : (
            <>
              <DataTable
                columns={trackerTableColumns}
                data={pageItems}
                loading={loading}
                getRowId={(row) => row.applicationId}
                onRowClick={openItem}
                emptyTitle="No applications match this search"
              />
              <DataTablePagination page={page} pageCount={pageCount} onPageChange={setPage} />
            </>
          )}
        </>
      )}

      <ApplicationDetailSheet item={selected} open={sheetOpen} onOpenChange={setSheetOpen} onChanged={load} />
    </div>
  );
}
