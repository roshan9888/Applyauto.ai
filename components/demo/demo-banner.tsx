"use client";

import { FlaskConical, RotateCcw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useDemoMode } from "./demo-mode-provider";

export function DemoBanner() {
  const { enabled, ready, disable, reset } = useDemoMode();
  if (!ready || !enabled) return null;

  return (
    <div className="flex min-h-9 shrink-0 flex-wrap items-center justify-center gap-x-3 gap-y-1 bg-primary px-4 py-1.5 text-xs font-medium text-primary-foreground">
      <span className="inline-flex items-center gap-1.5">
        <FlaskConical className="h-3.5 w-3.5 shrink-0" aria-hidden />
        {/* Full explanation on wider screens; a narrow mobile viewport wraps this to
            multiple lines inside a fixed-height row otherwise, clipping the text. */}
        <span className="hidden sm:inline">Demo Mode — synthetic candidate, jobs and activity only. No real employer, LLM or submission ever runs.</span>
        <span className="sm:hidden">Demo Mode — synthetic data only</span>
      </span>
      <Button variant="ghost" size="sm" className="h-6 gap-1 px-2 text-primary-foreground hover:bg-primary-foreground/15 hover:text-primary-foreground" onClick={reset}>
        <RotateCcw className="h-3 w-3" aria-hidden />
        Reset demo data
      </Button>
      <Button variant="ghost" size="sm" className="h-6 gap-1 px-2 text-primary-foreground hover:bg-primary-foreground/15 hover:text-primary-foreground" onClick={disable}>
        <X className="h-3 w-3" aria-hidden />
        Exit demo
      </Button>
    </div>
  );
}
