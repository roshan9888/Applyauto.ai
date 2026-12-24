"use client";

import { Menu } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { NAV_ITEMS, isNavItemActive } from "./nav-config";
import { useSystemStatus } from "./use-system-status";

export function MobileNav() {
  const pathname = usePathname();
  const status = useSystemStatus();
  const [open, setOpen] = useState(false);

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button variant="ghost" size="icon" className="md:hidden" aria-label="Open navigation menu">
          <Menu className="h-5 w-5" aria-hidden />
        </Button>
      </SheetTrigger>
      <SheetContent side="left" className="w-72 p-0">
        <SheetHeader className="h-14 justify-center border-b border-border px-4">
          <SheetTitle className="flex items-center gap-2 text-sm font-semibold">
            <span className="grid h-7 w-7 place-items-center rounded-md bg-primary text-sm font-bold text-primary-foreground">A</span>
            ApplyPilot AI
          </SheetTitle>
        </SheetHeader>
        <nav aria-label="Primary" className="space-y-0.5 overflow-y-auto p-2">
          {NAV_ITEMS.map((item) => {
            const active = isNavItemActive(pathname, item);
            const badge =
              item.showReviewBadge && status.pendingReviewCount != null && status.pendingReviewCount > 0 ? status.pendingReviewCount : null;
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setOpen(false)}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex min-h-11 items-center gap-2.5 rounded-md px-2.5 py-2 text-sm font-medium transition-colors",
                  active ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
                )}
              >
                <item.icon className="h-4 w-4 shrink-0" aria-hidden />
                <span className="truncate">{item.label}</span>
                {badge != null && (
                  <Badge variant="default" className="ml-auto h-5 min-w-5 justify-center px-1 text-[11px]">
                    {badge}
                  </Badge>
                )}
              </Link>
            );
          })}
        </nav>
      </SheetContent>
    </Sheet>
  );
}
