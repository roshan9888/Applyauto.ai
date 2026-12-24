import {
  BarChart3,
  Briefcase,
  ClipboardCheck,
  FileText,
  Globe,
  LayoutDashboard,
  ListChecks,
  PlusCircle,
  Settings,
  User,
  type LucideIcon,
} from "lucide-react";

export type NavItem = {
  label: string;
  href: string;
  icon: LucideIcon;
  /** Matches this item active for any sub-route under href, not just an exact match. */
  matchPrefix?: boolean;
  /** Shows the live pending-review count badge next to this item. */
  showReviewBadge?: boolean;
};

export const NAV_ITEMS: NavItem[] = [
  { label: "Overview", href: "/overview", icon: LayoutDashboard },
  { label: "Add Jobs", href: "/jobs/add", icon: PlusCircle },
  { label: "Job Workspace", href: "/jobs", icon: Briefcase, matchPrefix: true },
  { label: "Applications", href: "/applications", icon: ListChecks, matchPrefix: true },
  { label: "Review Center", href: "/review", icon: ClipboardCheck, matchPrefix: true, showReviewBadge: true },
  { label: "Resume Studio", href: "/resume", icon: FileText },
  { label: "Browser Monitor", href: "/browser", icon: Globe },
  { label: "AI Analytics", href: "/analytics", icon: BarChart3 },
  { label: "Candidate Profile", href: "/profile", icon: User },
  { label: "Settings", href: "/settings", icon: Settings },
];

function navItemMatches(pathname: string, item: NavItem): boolean {
  if (item.matchPrefix) return pathname === item.href || pathname.startsWith(`${item.href}/`);
  return pathname === item.href;
}

/** The single best-matching nav item for a path — exact matches win, then the longest prefix match, so a route like /jobs/add (its own nav item) never also lights up /jobs (Job Workspace). */
export function getActiveNavItem(pathname: string): NavItem | undefined {
  const exact = NAV_ITEMS.find((item) => item.href === pathname);
  if (exact) return exact;
  return NAV_ITEMS.filter((item) => navItemMatches(pathname, item)).sort((a, b) => b.href.length - a.href.length)[0];
}

export function isNavItemActive(pathname: string, item: NavItem): boolean {
  return getActiveNavItem(pathname)?.href === item.href;
}
