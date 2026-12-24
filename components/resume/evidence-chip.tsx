"use client";

import { FileSearch } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

/** A clickable reference to a supporting fact behind a claim — 7F's "clickable evidence references." */
export function EvidenceChip({ factId, claim, reason }: { factId: string; claim: string; reason: string }) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" className="inline-flex">
          <Badge variant="outline" className="cursor-pointer gap-1 hover:bg-muted">
            <FileSearch className="h-3 w-3" aria-hidden />
            Evidence
          </Badge>
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-72 text-sm">
        <p className="font-medium text-foreground">{claim}</p>
        <p className="mt-1 text-xs text-muted-foreground">{reason}</p>
        <p className="mt-2 font-mono text-[10px] text-muted-foreground/70">{factId}</p>
      </PopoverContent>
    </Popover>
  );
}
