"use client";

import {
  BarChart3,
  Briefcase,
  ClipboardCheck,
  FileText,
  FlaskConical,
  Globe,
  LayoutDashboard,
  Moon,
  PlusCircle,
  Search,
  Settings,
  Sun,
  User,
} from "lucide-react";
import { useTheme } from "next-themes";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command";
import { useDemoMode } from "@/components/demo/demo-mode-provider";

export const COMMAND_PALETTE_OPEN_EVENT = "applypilot:open-command-palette";

export function openCommandPalette() {
  window.dispatchEvent(new Event(COMMAND_PALETTE_OPEN_EVENT));
}

/**
 * Global Cmd+K / Ctrl+K palette. Navigation and theme actions only, per 7M —
 * never wires an approval or submission action to a keyboard shortcut.
 */
export function CommandPalette() {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const { setTheme } = useTheme();
  const { enabled: demoEnabled, enable: enableDemo, disable: disableDemo } = useDemoMode();

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen((prev) => !prev);
      }
    }
    function onOpenRequest() {
      setOpen(true);
    }
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener(COMMAND_PALETTE_OPEN_EVENT, onOpenRequest);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener(COMMAND_PALETTE_OPEN_EVENT, onOpenRequest);
    };
  }, []);

  function go(href: string) {
    setOpen(false);
    router.push(href);
  }

  return (
    <CommandDialog open={open} onOpenChange={setOpen}>
      <CommandInput placeholder="Search jobs, applications, or jump to a page…" />
      <CommandList>
        <CommandEmpty>No matching page or action.</CommandEmpty>
        <CommandGroup heading="Navigate">
          <CommandItem onSelect={() => go("/overview")}>
            <LayoutDashboard className="h-4 w-4" aria-hidden />
            Overview
          </CommandItem>
          <CommandItem onSelect={() => go("/jobs")}>
            <Briefcase className="h-4 w-4" aria-hidden />
            Job Workspace
          </CommandItem>
          <CommandItem onSelect={() => go("/applications")}>
            <Search className="h-4 w-4" aria-hidden />
            Applications
          </CommandItem>
          <CommandItem onSelect={() => go("/review")}>
            <ClipboardCheck className="h-4 w-4" aria-hidden />
            Pending reviews
          </CommandItem>
          <CommandItem onSelect={() => go("/resume")}>
            <FileText className="h-4 w-4" aria-hidden />
            Resume Studio
          </CommandItem>
          <CommandItem onSelect={() => go("/browser")}>
            <Globe className="h-4 w-4" aria-hidden />
            Browser Monitor
          </CommandItem>
          <CommandItem onSelect={() => go("/analytics")}>
            <BarChart3 className="h-4 w-4" aria-hidden />
            AI Analytics
          </CommandItem>
          <CommandItem onSelect={() => go("/profile")}>
            <User className="h-4 w-4" aria-hidden />
            Candidate Profile
          </CommandItem>
          <CommandItem onSelect={() => go("/settings")}>
            <Settings className="h-4 w-4" aria-hidden />
            Settings
          </CommandItem>
        </CommandGroup>
        <CommandSeparator />
        <CommandGroup heading="Actions">
          <CommandItem onSelect={() => go("/jobs/add")}>
            <PlusCircle className="h-4 w-4" aria-hidden />
            Add a job
          </CommandItem>
          <CommandItem onSelect={() => setTheme("light")}>
            <Sun className="h-4 w-4" aria-hidden />
            Switch to light theme
          </CommandItem>
          <CommandItem onSelect={() => setTheme("dark")}>
            <Moon className="h-4 w-4" aria-hidden />
            Switch to dark theme
          </CommandItem>
          <CommandItem
            onSelect={() => {
              setOpen(false);
              if (demoEnabled) disableDemo();
              else enableDemo();
            }}
          >
            <FlaskConical className="h-4 w-4" aria-hidden />
            {demoEnabled ? "Exit Demo Mode" : "Enter Demo Mode"}
          </CommandItem>
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  );
}
