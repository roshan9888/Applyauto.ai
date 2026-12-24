import type { BrowserContext } from "@playwright/test";

/** Pre-enables Demo Mode before first navigation — the same localStorage key `components/demo/demo-mode-provider.tsx` reads. */
export async function enableDemoMode(context: BrowserContext) {
  await context.addInitScript(() => window.localStorage.setItem("applypilot:demo-mode", "1"));
}

export const SHELL_PAGES: Array<[path: string, label: string]> = [
  ["/overview", "Overview"],
  ["/jobs", "Job Workspace"],
  ["/jobs/add", "Add Jobs"],
  ["/jobs/demo-job-01", "Job Detail"],
  ["/applications", "Applications"],
  ["/review", "Review Center"],
  ["/review/demo-job-01", "Review Detail"],
  ["/resume", "Resume Studio"],
  ["/browser", "Browser Monitor"],
  ["/analytics", "AI Analytics"],
  ["/profile", "Candidate Profile"],
  ["/settings", "Settings"],
];
