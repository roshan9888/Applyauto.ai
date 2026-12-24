"use client";

import { useEffect, useState } from "react";
import { useApiFetch } from "@/components/demo/use-api-fetch";

export type SystemStatus = {
  pendingReviewCount: number | null;
  workerHealthy: boolean | null;
  loading: boolean;
};

const POLL_MS = 20_000;

/**
 * Adaptive-enough polling for the sidebar/topbar's always-visible indicators;
 * see docs/FRONTEND_ARCHITECTURE.md 7N. Goes through useApiFetch(), not raw
 * fetch() — a Demo Mode session must never reach the real backend, including
 * from this background poll, or the badge/health indicator would silently
 * show real-database state next to pages rendering synthetic demo data.
 */
export function useSystemStatus(): SystemStatus {
  const apiFetch = useApiFetch();
  const [status, setStatus] = useState<SystemStatus>({ pendingReviewCount: null, workerHealthy: null, loading: true });

  useEffect(() => {
    let cancelled = false;

    async function poll() {
      try {
        const [trackerRes, readyRes] = await Promise.all([
          apiFetch("/api/tracker?state=READY_FOR_REVIEW&pageSize=1", { cache: "no-store" }),
          apiFetch("/api/ready", { cache: "no-store" }),
        ]);
        if (cancelled) return;
        const tracker = trackerRes.ok ? await trackerRes.json() : null;
        const ready = readyRes.status === 503 || readyRes.ok ? await readyRes.json() : null;
        setStatus({
          pendingReviewCount: typeof tracker?.total === "number" ? tracker.total : null,
          workerHealthy: ready ? Boolean(ready.ready) : null,
          loading: false,
        });
      } catch {
        if (!cancelled) setStatus((prev) => ({ ...prev, loading: false }));
      }
    }

    poll();
    const interval = setInterval(poll, POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [apiFetch]);

  return status;
}
