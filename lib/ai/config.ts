import type { AiProviderName, AiTaskType } from "@prisma/client";

export const AI_TASK_TYPES: AiTaskType[] = [
  "job_analysis",
  "matching",
  "evidence_retrieval",
  "resume_tailoring",
  "cover_letter",
  "screening_answer",
  "validation",
  "field_classification",
];

const envKey = (task: string) => task.toUpperCase();

/**
 * Phase 4's AI-gateway configuration surface — env-driven, same idiom as
 * lib/config.ts. Every field here is overridable per task via
 * `AI_PROVIDER_<TASK>` / `AI_MODEL_<TASK>` so e.g. job_analysis can run on a
 * cheaper model than resume_tailoring without code changes.
 */
export const aiConfig = {
  provider(task: AiTaskType): AiProviderName {
    const specific = process.env[`AI_PROVIDER_${envKey(task)}`]?.trim();
    const fallbackDefault = process.env.AI_PROVIDER_DEFAULT?.trim();
    return (specific || fallbackDefault || "openai") as AiProviderName;
  },
  model(task: AiTaskType, provider: AiProviderName): string {
    const specific = process.env[`AI_MODEL_${envKey(task)}`]?.trim();
    if (specific) return specific;
    const defaults: Record<AiProviderName, string> = {
      openai: process.env.OPENAI_MODEL?.trim() || "gpt-5.5",
      anthropic: process.env.ANTHROPIC_MODEL?.trim() || "claude-sonnet-5-6",
      ollama: process.env.OLLAMA_MODEL?.trim() || "llama3.1",
      mock: "mock",
    };
    return defaults[provider];
  },
  // "Allow fallback providers only when explicitly configured and authorized
  // for the candidate's data" — both an explicit opt-in flag AND an explicit
  // list are required; neither alone activates fallback.
  fallbackEnabled: () => process.env.AI_FALLBACK_ENABLED === "true",
  fallbackProviders(): AiProviderName[] {
    if (!this.fallbackEnabled()) return [];
    return (process.env.AI_FALLBACK_PROVIDERS?.split(",").map((s) => s.trim()).filter(Boolean) ?? []) as AiProviderName[];
  },
  requestTimeoutMs: () => Number(process.env.AI_REQUEST_TIMEOUT_MS || 60_000),
  maxRetries: () => Number(process.env.AI_MAX_RETRIES ?? 2),
  maxTokensPerTask: () => Number(process.env.AI_MAX_TOKENS_PER_TASK || 20_000),
  maxConcurrentTasks: () => Number(process.env.AI_MAX_CONCURRENT_TASKS || 3),
  maxCostPerApplicationUsd(): number | null {
    const v = process.env.AI_MAX_COST_PER_APPLICATION_USD;
    return v ? Number(v) : null;
  },
  dailyBudgetUsd(): number | null {
    const v = process.env.AI_DAILY_BUDGET_USD;
    return v ? Number(v) : null;
  },
  rateLimitRpm: (provider: AiProviderName) => Number(process.env[`AI_RATE_LIMIT_RPM_${provider.toUpperCase()}`] || 60),
  anthropicKey: () => process.env.ANTHROPIC_API_KEY?.trim() || "",
  anthropicBaseUrl: () => process.env.ANTHROPIC_BASE_URL?.trim() || "https://api.anthropic.com",
  ollamaBaseUrl: () => process.env.OLLAMA_BASE_URL?.trim() || "http://127.0.0.1:11434",
  /**
   * Pricing is never hardcoded (CLAUDE.md: "Never hardcode API keys or model
   * pricing"). Supply current figures via AI_PRICING_JSON — a JSON object
   * keyed "provider:model" -> { inputPer1M: number; outputPer1M: number }
   * (USD per 1,000,000 tokens). Without it, cost estimation reports 0 and
   * flags `costUnknown: true` rather than inventing a figure.
   */
  pricingTable(): Record<string, { inputPer1M: number; outputPer1M: number }> {
    const raw = process.env.AI_PRICING_JSON?.trim();
    if (!raw) return {};
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  },
  // 0 => INR figures are omitted from cost reporting rather than computed
  // from a guessed rate.
  usdToInr: () => Number(process.env.AI_USD_TO_INR_RATE || 0),
};
