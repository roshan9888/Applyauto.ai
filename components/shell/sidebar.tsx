"use client";

import { ChevronsLeft, ChevronsRight, CircleDot } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { NAV_ITEMS, isNavItemActive } from "./nav-config";
import { useSystemStatus } from "./use-system-status";

const COLLAPSE_KEY = "applypilot:sidebar-collapsed";

export function Sidebar() {
  const pathname = usePathname();
  const status = useSystemStatus();
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    setCollapsed(window.localStorage.getItem(COLLAPSE_KEY) === "1");
  }, []);

  function toggle() {
    setCollapsed((prev) => {
      const next = !prev;
      window.localStorage.setItem(COLLAPSE_KEY, next ? "1" : "0");
      return next;
    });
  }

  return (
    <aside
      className={cn(
        "hidden shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground transition-[width] duration-base ease-out md:flex",
        collapsed ? "w-[68px]" : "w-64",
      )}
    >
      <div className={cn("flex h-14 items-center gap-2 border-b border-sidebar-border px-4", collapsed && "justify-center px-0")}>
        <Link href="/overview" className="flex items-center gap-2 overflow-hidden" aria-label="ApplyPilot AI — overview">
          <span className="grid h-7 w-7 shrink-0 place-items-center rounded-md bg-primary text-sm font-bold text-primary-foreground">A</span>
          {!collapsed && <span className="truncate text-sm font-semibold tracking-tight">ApplyPilot AI</span>}
        </Link>
      </div>

      <nav aria-label="Primary" className="flex-1 overflow-y-auto px-2 py-3">
        <ul className="space-y-0.5">
          {NAV_ITEMS.map((item) => {
            const active = isNavItemActive(pathname, item);
            const badge =
              item.showReviewBadge && status.pendingReviewCount != null && status.pendingReviewCount > 0 ? status.pendingReviewCount : null;
            const link = (
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm font-medium transition-colors",
                  collapsed && "justify-center px-0",
                  active
                    ? "bg-sidebar-accent text-sidebar-accent-foreground"
                    : "text-sidebar-foreground/70 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground",
                )}
              >
                <item.icon className="h-4 w-4 shrink-0" aria-hidden />
                {!collapsed && <span className="truncate">{item.label}</span>}
                {!collapsed && badge != null && (
                  <Badge variant="default" className="ml-auto h-5 min-w-5 justify-center px-1 text-[11px]">
                    {badge}
                  </Badge>
                )}
              </Link>
            );
            return (
              <li key={item.href}>
                {collapsed ? (
                  <Tooltip>
                    <TooltipTrigger asChild>{link}</TooltipTrigger>
                    <TooltipContent side="right">
                      {item.label}
                      {badge != null ? ` (${badge})` : ""}
                    </TooltipContent>
                  </Tooltip>
                ) : (
                  link
                )}
              </li>
            );
          })}
        </ul>
      </nav>

      <Separator className="bg-sidebar-border" />

      <div className={cn("flex items-center gap-2 px-3 py-3", collapsed && "justify-center px-0")}>
        <Tooltip>
          <TooltipTrigger asChild>
            <span className={cn("inline-flex h-2 w-2 shrink-0 rounded-full", status.workerHealthy ? "bg-success" : status.workerHealthy === false ? "bg-destructive" : "bg-muted-foreground/40")}>
              <CircleDot className="sr-only" aria-hidden />
            </span>
          </TooltipTrigger>
          <TooltipContent side="right">
            {status.workerHealthy == null ? "Checking system health…" : status.workerHealthy ? "All systems operational" : "A system dependency is unavailable — see Settings"}
          </TooltipContent>
        </Tooltip>
        {!collapsed && (
          <Link href="/profile" className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-1 py-1 hover:bg-sidebar-accent/60">
            <Avatar className="h-6 w-6">
              <AvatarFallback className="text-[11px]">CP</AvatarFallback>
            </Avatar>
            <span className="truncate text-xs font-medium text-sidebar-foreground/80">Candidate profile</span>
          </Link>
        )}
        <Button variant="ghost" size="icon" className="h-7 w-7 shrink-0 text-sidebar-foreground/60 hover:text-sidebar-foreground" onClick={toggle} aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}>
          {collapsed ? <ChevronsRight className="h-4 w-4" aria-hidden /> : <ChevronsLeft className="h-4 w-4" aria-hidden />}
        </Button>
      </div>
    </aside>
  );
}
