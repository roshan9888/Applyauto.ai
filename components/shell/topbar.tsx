"use client";

import { Bell, CheckCircle2, Command, PlusCircle, Search, User } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ThemeToggle } from "@/components/theme-toggle";
import { useApiFetch } from "@/components/demo/use-api-fetch";
import { Breadcrumbs } from "./breadcrumbs";
import { MobileNav } from "./mobile-nav";
import { openCommandPalette } from "./command-palette";

type ReadyNotifications = {
  recentFailures: { id: string; queue: string; lastError: string; updatedAt: string }[];
  recentWorkflowTransitions: { applicationId: string; reason: string; occurredAt: string }[];
};

export function Topbar() {
  const apiFetch = useApiFetch();
  const [notifications, setNotifications] = useState<ReadyNotifications | null>(null);

  useEffect(() => {
    let cancelled = false;
    apiFetch("/api/ready", { cache: "no-store" })
      .then((res) => res.json())
      .then((data) => {
        if (!cancelled) setNotifications({ recentFailures: data.recentFailures ?? [], recentWorkflowTransitions: data.recentWorkflowTransitions ?? [] });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [apiFetch]);

  const notificationCount = notifications?.recentFailures.length ?? 0;

  return (
    <header className="flex h-14 items-center gap-3 border-b border-border bg-background px-4">
      <MobileNav />
      <Breadcrumbs />

      <div className="ml-auto flex items-center gap-2">
        <Button variant="outline" size="sm" className="hidden gap-2 text-muted-foreground sm:flex" onClick={openCommandPalette}>
          <Search className="h-3.5 w-3.5" aria-hidden />
          Search
          <kbd className="ml-2 inline-flex items-center gap-0.5 rounded border border-border bg-muted px-1.5 py-0.5 text-[10px] font-medium">
            <Command className="h-2.5 w-2.5" aria-hidden />K
          </kbd>
        </Button>
        <Button variant="ghost" size="icon" className="sm:hidden" aria-label="Search" onClick={openCommandPalette}>
          <Search className="h-4 w-4" aria-hidden />
        </Button>

        <Button asChild size="sm" className="hidden gap-1.5 md:flex">
          <Link href="/jobs/add">
            <PlusCircle className="h-3.5 w-3.5" aria-hidden />
            Quick Add Job
          </Link>
        </Button>

        <Popover>
          <PopoverTrigger asChild>
            <Button variant="ghost" size="icon" className="relative" aria-label={`Notifications${notificationCount > 0 ? ` (${notificationCount} unread)` : ""}`}>
              <Bell className="h-4 w-4" aria-hidden />
              {notificationCount > 0 && <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-destructive" aria-hidden />}
            </Button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-80 p-0">
            <div className="border-b border-border px-3 py-2 text-xs font-medium text-muted-foreground">Recent activity</div>
            <div className="max-h-72 overflow-y-auto">
              {!notifications || (notifications.recentFailures.length === 0 && notifications.recentWorkflowTransitions.length === 0) ? (
                <div className="flex flex-col items-center gap-1.5 px-3 py-6 text-center">
                  <CheckCircle2 className="h-4 w-4 text-success" aria-hidden />
                  <p className="text-xs text-muted-foreground">Nothing to report right now.</p>
                </div>
              ) : (
                <ul className="divide-y divide-border">
                  {notifications.recentFailures.map((f) => (
                    <li key={f.id} className="px-3 py-2 text-xs">
                      <p className="font-medium text-destructive-text">{f.queue} task failed</p>
                      <p className="mt-0.5 truncate text-muted-foreground">{f.lastError}</p>
                    </li>
                  ))}
                  {notifications.recentWorkflowTransitions.map((t, i) => (
                    <li key={`${t.applicationId}-${i}`} className="px-3 py-2 text-xs">
                      <p className="text-foreground">{t.reason}</p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </PopoverContent>
        </Popover>

        <ThemeToggle />

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" aria-label="User menu">
              <User className="h-4 w-4" aria-hidden />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuLabel>Local candidate account</DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild>
              <Link href="/profile">Candidate profile</Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <Link href="/settings">Settings</Link>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
