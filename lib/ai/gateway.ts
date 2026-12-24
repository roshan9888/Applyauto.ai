import type { z } from "zod";
import type { AiProviderName, AiTaskType } from "@prisma/client";
import { prisma } from "../db";
import { logger } from "../log";
import { UserFacingError } from "../ai";
import { aiConfig } from "./config";
import { assertWithinBudget, estimateCostUsd, BudgetExceededError } from "./budget";
import { rateLimiterFor } from "./rateLimiter";
import { MockProvider } from "./providers/mock";
import { OpenAiProvider } from "./providers/openai";
import { AnthropicProvider } from "./providers/anthropic";
import { OllamaProvider } from "./providers/ollama";
import { ProviderError, type AiProvider } from "./providers/types";

const PROVIDERS: Record<AiProviderName, AiProvider> = {
  openai: new OpenAiProvider(),
  anthropic: new AnthropicProvider(),
  ollama: new OllamaProvider(),
  mock: new MockProvider(),
};

export function providerFor(name: AiProviderName): AiProvider {
  return PROVIDERS[name];
}

export type GenerateParams<S extends z.ZodTypeAny> = {
  task: AiTaskType;
  schema: S;
  schemaName: string;
  instructions: string;
  input: string;
  promptVersion: string;
  ownerId: string;
  applicationId?: string;
  maxOutputTokens?: number;
  reasoningEffort?: "none" | "low" | "medium" | "high";
  signal?: AbortSignal;
  /** Override the task's configured provider/model — tests and the evaluation harness use this to force the mock provider. */
  provider?: AiProviderName;
  model?: string;
};

export type GenerateResult<T> = {
  data: T;
  provider: AiProviderName;
  model: string;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  durationMs: number;
  retryCount: number;
};

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * The single entry point every AI agent in lib/ai/* calls through — never a
 * provider class directly. Owns task→provider/model selection, budget
 * enforcement, rate limiting, bounded retries with backoff, an optional
 * configured fallback provider, per-call usage accounting (persisted to
 * AiUsageEvent, Phase 4 item 11) and cancellation.
 */
export async function generateStructured<S extends z.ZodTypeAny>(params: GenerateParams<S>): Promise<GenerateResult<z.infer<S>>> {
  await assertWithinBudget(params.ownerId, params.applicationId).catch(async (err) => {
    if (err instanceof BudgetExceededError) {
      await recordUsage({ ...params, provider: params.provider ?? aiConfig.provider(params.task), model: params.model ?? "", inputTokens: 0, outputTokens: 0, durationMs: 0, retryCount: 0, status: "budget_blocked", errorMessage: err.message });
    }
    throw err;
  });

  const primaryProvider = params.provider ?? aiConfig.provider(params.task);
  const candidates: AiProviderName[] = [primaryProvider, ...(params.provider ? [] : aiConfig.fallbackProviders().filter((p) => p !== primaryProvider))];

  let lastErr: unknown;
  for (const providerName of candidates) {
    const model = params.model ?? aiConfig.model(params.task, providerName);
    try {
      return await callWithRetries({ ...params, providerName, model });
    } catch (err) {
      lastErr = err;
      logger.warn({ task: params.task, provider: providerName, model, err: String(err) }, "ai provider attempt failed, trying next candidate if any");
    }
  }
  throw lastErr instanceof Error ? lastErr : new UserFacingError("The AI request failed. Please retry.");
}

async function callWithRetries<S extends z.ZodTypeAny>(
  params: GenerateParams<S> & { providerName: AiProviderName; model: string },
): Promise<GenerateResult<z.infer<S>>> {
  const provider = providerFor(params.providerName);
  const maxRetries = aiConfig.maxRetries();
  const maxOutputTokens = params.maxOutputTokens ?? aiConfig.maxTokensPerTask();

  let attempt = 0;
  let retryCount = 0;
  for (;;) {
    attempt++;
    const startedAt = Date.now();
    // The mock provider never calls a real external API, so there is nothing for a rate
    // limit to protect — skipping it here avoids a shared, process-wide limiter artificially
    // stalling later tests once the whole suite's mock-provider call volume crosses the
    // configured RPM within a trailing 60s window (found via tests/e2e-pipeline.spec.ts
    // timing out only when run as part of the full suite, never in isolation).
    if (params.providerName !== "mock") await rateLimiterFor(params.providerName).acquire(params.signal);
    try {
      const result = await provider.generateStructured({
        schema: params.schema,
        schemaName: params.schemaName,
        instructions: params.instructions,
        input: params.input,
        model: params.model,
        maxOutputTokens,
        reasoningEffort: params.reasoningEffort,
        signal: params.signal,
      });
      const durationMs = Date.now() - startedAt;
      const { costUsd } = estimateCostUsd(params.providerName, params.model, result.inputTokens, result.outputTokens);
      await recordUsage({
        ...params,
        provider: params.providerName,
        inputTokens: result.inputTokens,
        outputTokens: result.outputTokens,
        durationMs,
        retryCount,
        status: "success",
      });
      return { data: result.data, provider: params.providerName, model: params.model, inputTokens: result.inputTokens, outputTokens: result.outputTokens, costUsd, durationMs, retryCount };
    } catch (err) {
      const durationMs = Date.now() - startedAt;
      if (err instanceof Error && err.name === "AbortError") {
        await recordUsage({ ...params, provider: params.providerName, inputTokens: 0, outputTokens: 0, durationMs, retryCount, status: "cancelled" });
        throw err;
      }
      const transient = err instanceof ProviderError ? err.transient : true;
      if (!transient || attempt > maxRetries) {
        await recordUsage({ ...params, provider: params.providerName, inputTokens: 0, outputTokens: 0, durationMs, retryCount, status: "error", errorMessage: String(err instanceof Error ? err.message : err) });
        throw err;
      }
      retryCount++;
      await sleep(Math.min(500 * 2 ** (attempt - 1), 8_000));
    }
  }
}

async function recordUsage(params: {
  task: AiTaskType;
  promptVersion: string;
  ownerId: string;
  applicationId?: string;
  provider: AiProviderName;
  model: string;
  inputTokens: number;
  outputTokens: number;
  durationMs: number;
  retryCount: number;
  status: "success" | "error" | "cancelled" | "budget_blocked";
  errorMessage?: string;
  cacheHit?: boolean;
}) {
  const { costUsd } = estimateCostUsd(params.provider, params.model, params.inputTokens, params.outputTokens);
  try {
    await prisma.aiUsageEvent.create({
      data: {
        ownerId: params.ownerId,
        applicationId: params.applicationId,
        provider: params.provider,
        model: params.model,
        taskType: params.task,
        promptVersion: params.promptVersion,
        inputTokens: params.inputTokens,
        outputTokens: params.outputTokens,
        estimatedCostUsd: costUsd,
        durationMs: params.durationMs,
        retryCount: params.retryCount,
        cacheHit: params.cacheHit ?? false,
        status: params.status,
        errorMessage: params.errorMessage?.slice(0, 2000),
      },
    });
  } catch (err) {
    // Usage accounting must never take down an AI call that otherwise succeeded.
    logger.error({ err: String(err) }, "failed to record AiUsageEvent");
  }
}

/** Logs a zero-cost usage row for a cache hit (Phase 4 item 11's "cache hit" metric) without calling any provider. */
export async function recordCacheHit(params: { task: AiTaskType; promptVersion: string; ownerId: string; applicationId?: string }) {
  await recordUsage({ ...params, provider: aiConfig.provider(params.task), model: "cache", inputTokens: 0, outputTokens: 0, durationMs: 0, retryCount: 0, status: "success", cacheHit: true });
}

export async function healthCheckAll(): Promise<Record<AiProviderName, { healthy: boolean; detail?: string }>> {
  const entries = await Promise.all(
    (Object.keys(PROVIDERS) as AiProviderName[]).map(async (name) => [name, await PROVIDERS[name].healthCheck()] as const),
  );
  return Object.fromEntries(entries) as Record<AiProviderName, { healthy: boolean; detail?: string }>;
}
