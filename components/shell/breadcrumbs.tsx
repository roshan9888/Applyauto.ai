"use client";

import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Fragment } from "react";
import { getActiveNavItem } from "./nav-config";

function titleCase(segment: string) {
  if (/^[0-9a-f-]{8,}$/i.test(segment)) return "Detail";
  return segment.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export function Breadcrumbs() {
  const pathname = usePathname();
  const segments = pathname.split("/").filter(Boolean);
  if (segments.length === 0) return null;

  const activeItem = getActiveNavItem(pathname);
  const activeSegmentCount = activeItem ? activeItem.href.split("/").filter(Boolean).length : 0;

  const crumbs = activeItem
    ? [
        { href: activeItem.href, label: activeItem.label },
        ...segments.slice(activeSegmentCount).map((segment, i) => ({
          href: `/${segments.slice(0, activeSegmentCount + i + 1).join("/")}`,
          label: titleCase(segment),
        })),
      ]
    : segments.map((segment, i) => ({ href: `/${segments.slice(0, i + 1).join("/")}`, label: titleCase(segment) }));

  return (
    <nav aria-label="Breadcrumb" className="flex items-center gap-1 text-sm">
      {crumbs.map((crumb, i) => {
        const isLast = i === crumbs.length - 1;
        return (
          <Fragment key={crumb.href}>
            {i > 0 && <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />}
            {isLast ? (
              <span className="font-medium text-foreground" aria-current="page">
                {crumb.label}
              </span>
            ) : (
              <Link href={crumb.href} className="text-muted-foreground hover:text-foreground">
                {crumb.label}
              </Link>
            )}
          </Fragment>
        );
      })}
    </nav>
  );
}
