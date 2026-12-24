import type { AiProviderName } from "@prisma/client";
import { aiConfig } from "./config";

/**
 * In-process sliding-window rate limiter, one bucket per provider. This app
 * is a single local candidate running at most one worker process (Phase 3's
 * scope — see CLAUDE.md), so a process-local limiter is the right scope; a
 * Redis-backed one would be needed only for multiple concurrent app
 * instances sharing a provider quota, which is out of scope here.
 */
class SlidingWindowLimiter {
  private hits: number[] = [];
  constructor(private limitPerMinute: number) {}

  /** Resolves once a call is allowed to proceed, waiting out the window if needed. */
  async acquire(signal?: AbortSignal): Promise<void> {
    for (;;) {
      const now = Date.now();
      this.hits = this.hits.filter((t) => now - t < 60_000);
      if (this.hits.length < this.limitPerMinute) {
        this.hits.push(now);
        return;
      }
      const waitMs = 60_000 - (now - this.hits[0]) + 5;
      await sleep(Math.min(waitMs, 5000), signal);
    }
  }
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new DOMException("Aborted", "AbortError"));
    const t = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(t);
      reject(new DOMException("Aborted", "AbortError"));
    });
  });
}

const limiters = new Map<AiProviderName, SlidingWindowLimiter>();

export function rateLimiterFor(provider: AiProviderName): SlidingWindowLimiter {
  let limiter = limiters.get(provider);
  if (!limiter) {
    limiter = new SlidingWindowLimiter(aiConfig.rateLimitRpm(provider));
    limiters.set(provider, limiter);
  }
  return limiter;
}
