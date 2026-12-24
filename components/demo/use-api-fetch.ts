"use client";

import { useCallback } from "react";
import { demoFetch } from "@/lib/demo/router";
import { useDemoMode } from "./demo-mode-provider";

/**
 * Every page-level data call in the Phase 7 frontend goes through this hook
 * instead of calling `fetch` directly, so Demo Mode is a single switch with
 * zero per-page special-casing: real sessions hit the real API unchanged,
 * demo sessions never leave the browser tab (see lib/demo/router.ts).
 */
export function useApiFetch() {
  const { enabled, ready } = useDemoMode();
  return useCallback(
    (input: string, init?: RequestInit) => {
      // Before DemoModeProvider has read localStorage, neither answer is
      // safe to act on yet — a real page's first-render effect would
      // otherwise fire one wasted (and in Demo Mode, 404ing) request
      // against the real backend a tick before `enabled` flips true.
      // Staying pending here means every page's own `useEffect` (which
      // already depends on this function's identity) just re-fires once
      // automatically, with no page-level change needed.
      if (!ready) return new Promise<Response>(() => {});
      return enabled ? demoFetch(input, init) : fetch(input, init);
    },
    [enabled, ready],
  );
}
