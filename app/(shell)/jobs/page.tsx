"use client";

import type { WorkflowState } from "@prisma/client";
import { Briefcase, PlusCircle } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { DataTable, DataTablePagination } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { useApiFetch } from "@/components/demo/use-api-fetch";
import { useDemoMode } from "@/components/demo/demo-mode-provider";
import { PageHeader } from "@/components/shell/page-header";
import { JobCard } from "@/components/jobs/job-card";
import { JobFiltersBar } from "@/components/jobs/job-filters-bar";
import { jobsTableColumns } from "@/components/jobs/jobs-table-columns";
import { DEFAULT_FILTERS, type JobsFilters, type JobsView, type JobTrackerItem } from "@/components/jobs/types";

const VIEW_STORAGE_KEY = "applypilot:jobs-view";
const FILTERS_STORAGE_KEY = "applypilot:jobs-filters";
const PAGE_SIZE = 12;

export default function JobWorkspacePage() {
  return (
    <Suspense fallback={null}>
      <JobWorkspaceContent />
    </Suspense>
  );
}

function JobWorkspaceContent() {
  const apiFetch = useApiFetch();
  const { resetCount } = useDemoMode();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const [items, setItems] = useState<JobTrackerItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState<JobsView>("table");
  const [sort, setSort] = useState("updatedAt");
  const [filters, setFilters] = useState<JobsFilters>(DEFAULT_FILTERS);
  const [page, setPage] = useState(0);
  const [hydrated, setHydrated] = useState(false);

  // Restore persisted view/filters once on mount — URL params win over localStorage so a shared link is reproducible.
  useEffect(() => {
    const storedView = window.localStorage.getItem(VIEW_STORAGE_KEY) as JobsView | null;
    if (storedView === "table" || storedView === "grid") setView(storedView);

    const storedFilters = window.localStorage.getItem(FILTERS_STORAGE_KEY);
    let next = DEFAULT_FILTERS;
    if (storedFilters) {
      try {
        next = { ...DEFAULT_FILTERS, ...JSON.parse(storedFilters) };
      } catch {
        // ignore corrupt local storage
      }
    }
    const urlSearch = searchParams.get("q");
    const urlState = searchParams.get("state");
    if (urlSearch != null) next = { ...next, search: urlSearch };
    if (urlState != null) next = { ...next, state: urlState as WorkflowState | "ALL" };
    setFilters(next);
    setSort(searchParams.get("sort") ?? "updatedAt");
    setHydrated(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    window.localStorage.setItem(VIEW_STORAGE_KEY, view);
    window.localStorage.setItem(FILTERS_STORAGE_KEY, JSON.stringify(filters));
    const params = new URLSearchParams();
    if (filters.search) params.set("q", filters.search);
    if (filters.state !== "ALL") params.set("state", filters.state);
    if (sort !== "updatedAt") params.set("sort", sort);
    const qs = params.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    setPage(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, filters, sort, hydrated]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ pageSize: "100", sort });
      if (filters.state !== "ALL") params.set("state", filters.state);
      if (filters.search) params.set("search", filters.search);
      const res = await apiFetch(`/api/tracker?${params.toString()}`, { cache: "no-store" });
      if (!res.ok) throw new Error("Could not load the job workspace.");
      const data = await res.json();
      setItems(data.items ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load the job workspace.");
    } finally {
      setLoading(false);
    }
  }, [apiFetch, sort, filters.state, filters.search]);

  useEffect(() => {
    if (hydrated) load();
  }, [hydrated, load, resetCount]);

  const filtered = useMemo(
    () => (items ?? []).filter((i) => (i.matchScore ?? 0) >= filters.minScore && (i.matchScore ?? 0) <= filters.maxScore),
    [items, filters.minScore, filters.maxScore],
  );

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const pageItems = filtered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);

  if (error) {
    return (
      <div>
        <PageHeader title="Job Workspace" />
        <ErrorState description={error} onRetry={load} />
      </div>
    );
  }

  const noJobsAtAll = !loading && (items ?? []).length === 0;

  return (
    <div>
      <PageHeader
        title="Job Workspace"
        description="Every manually imported job, its workflow state and compatibility score."
        actions={
          <Button asChild size="sm" className="gap-1.5">
            <Link href="/jobs/add">
              <PlusCircle className="h-3.5 w-3.5" aria-hidden />
              Add Jobs
            </Link>
          </Button>
        }
      />

      {noJobsAtAll ? (
        <EmptyState
          icon={Briefcase}
          title="No jobs imported yet"
          description="Paste a job URL or import a CSV batch to populate your workspace."
          action={
            <Button asChild size="sm">
              <Link href="/jobs/add">
                <PlusCircle className="h-3.5 w-3.5" aria-hidden />
                Add your first job
              </Link>
            </Button>
          }
        />
      ) : (
        <>
          <JobFiltersBar filters={filters} onChange={setFilters} view={view} onViewChange={setView} sort={sort} onSortChange={setSort} />

          {view === "table" ? (
            <DataTable
              columns={jobsTableColumns}
              data={pageItems}
              loading={loading}
              getRowId={(row) => row.applicationId}
              onRowClick={(row) => router.push(`/jobs/${row.jobId}`)}
              emptyTitle="No jobs match these filters"
              emptyDescription="Try widening your search, state or score filters."
            />
          ) : loading ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {Array.from({ length: 8 }).map((_, i) => (
                <div key={i} className="h-[108px] animate-pulse rounded-lg border border-border bg-muted/40" />
              ))}
            </div>
          ) : pageItems.length === 0 ? (
            <EmptyState title="No jobs match these filters" description="Try widening your search, state or score filters." />
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {pageItems.map((item) => (
                <JobCard key={item.applicationId} item={item} />
              ))}
            </div>
          )}

          <DataTablePagination page={page} pageCount={pageCount} onPageChange={setPage} />
        </>
      )}
    </div>
  );
}
