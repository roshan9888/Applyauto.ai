import type { z } from "zod";
import type { AiProviderName } from "@prisma/client";

export type StructuredCallParams<S extends z.ZodTypeAny> = {
  schema: S;
  schemaName: string;
  instructions: string;
  input: string;
  model: string;
  maxOutputTokens?: number;
  /** Only meaningful to providers with a reasoning-effort knob (OpenAI) — others ignore it. */
  reasoningEffort?: "none" | "low" | "medium" | "high";
  signal?: AbortSignal;
};

export type StructuredCallResult<T> = {
  data: T;
  inputTokens: number;
  outputTokens: number;
};

/** A transient failure is worth retrying (timeout, 429, 5xx); anything else is not. */
export class ProviderError extends Error {
  constructor(
    message: string,
    public transient: boolean,
    public cause?: unknown,
  ) {
    super(message);
    this.name = "ProviderError";
  }
}

export interface AiProvider {
  readonly name: AiProviderName;
  generateStructured<S extends z.ZodTypeAny>(params: StructuredCallParams<S>): Promise<StructuredCallResult<z.infer<S>>>;
  healthCheck(): Promise<{ healthy: boolean; detail?: string }>;
}
