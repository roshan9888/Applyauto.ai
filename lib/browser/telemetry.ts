import type { BrowserEventKind } from "@prisma/client";
import { prisma } from "../db";
import { logger } from "../log";
import type { AtsPlatform } from "./types";

/**
 * Phase 5 item 12's observability layer. Mirrors lib/ai's AiUsageEvent
 * pattern: accounting-only fields (counts, durations, confidence scores),
 * never credentials, cookies, session tokens, personal documents or raw
 * sensitive field values. `metrics` is a plain JSON bag of numbers/strings
 * the caller already sanitized — this function does not inspect it, so
 * every call site is responsible for only passing safe summary data.
 */
export async function recordBrowserEvent(params: {
  ownerId: string;
  applicationId?: string;
  kind: BrowserEventKind;
  platform?: AtsPlatform;
  durationMs?: number;
  metrics?: Record<string, string | number | boolean>;
  errorMessage?: string;
}) {
  try {
    await prisma.browserTelemetryEvent.create({
      data: {
        ownerId: params.ownerId,
        applicationId: params.applicationId,
        kind: params.kind,
        platform: params.platform,
        durationMs: params.durationMs,
        metrics: params.metrics ?? undefined,
        errorMessage: params.errorMessage?.slice(0, 500),
      },
    });
  } catch (err) {
    // Telemetry must never fail the pipeline it's observing.
    logger.warn({ err: String(err), kind: params.kind }, "failed to record browser telemetry event");
  }
}

export async function browserTelemetrySummary(ownerId: string, sinceMs = 24 * 3600 * 1000) {
  const since = new Date(Date.now() - sinceMs);
  const events = await prisma.browserTelemetryEvent.findMany({ where: { ownerId, createdAt: { gte: since } } });
  const byKind: Record<string, number> = {};
  for (const e of events) byKind[e.kind] = (byKind[e.kind] ?? 0) + 1;
  const durations = events.filter((e) => e.durationMs != null).map((e) => e.durationMs!);
  const avgDurationMs = durations.length ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length) : null;
  return { totalEvents: events.length, byKind, avgDurationMs, crashes: byKind.session_crashed ?? 0 };
}
