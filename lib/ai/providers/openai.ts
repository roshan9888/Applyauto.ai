import OpenAI from "openai";
import { zodTextFormat } from "openai/helpers/zod";
import type { z } from "zod";
import { config } from "../../config";
import { UserFacingError } from "../../ai";
import { aiConfig } from "../config";
import { ProviderError, type AiProvider, type StructuredCallParams, type StructuredCallResult } from "./types";

let client: OpenAI | null = null;
function getClient(timeoutMs: number) {
  const apiKey = config.openaiKey();
  if (!apiKey) throw new UserFacingError("OPENAI_API_KEY is not set. Add it to .env.local and restart the app.");
  // maxRetries: 0 — the gateway (lib/ai/gateway.ts) owns bounded retries so
  // usage accounting sees every attempt, not just the SDK's own hidden ones.
  client ??= new OpenAI({ apiKey, maxRetries: 0, timeout: timeoutMs });
  return client;
}

function isTransient(status: number | undefined) {
  return status === undefined || status === 408 || status === 429 || status >= 500;
}

export class OpenAiProvider implements AiProvider {
  readonly name = "openai" as const;

  async generateStructured<S extends z.ZodTypeAny>(params: StructuredCallParams<S>): Promise<StructuredCallResult<z.infer<S>>> {
    const client = getClient(aiConfig.requestTimeoutMs());
    try {
      const res = await client.responses.parse(
        {
          model: params.model,
          reasoning: { effort: params.reasoningEffort ?? "low" },
          store: false,
          instructions: params.instructions,
          input: params.input,
          text: { format: zodTextFormat(params.schema, params.schemaName) },
          max_output_tokens: params.maxOutputTokens,
        },
        { signal: params.signal },
      );
      if (!res.output_parsed) throw new ProviderError("OpenAI returned no parsed output.", true);
      return {
        data: res.output_parsed as z.infer<S>,
        inputTokens: res.usage?.input_tokens ?? 0,
        outputTokens: res.usage?.output_tokens ?? 0,
      };
    } catch (err) {
      if (err instanceof ProviderError) throw err;
      if (err instanceof OpenAI.APIError) throw new ProviderError(`OpenAI request failed (${err.status ?? "network"}).`, isTransient(err.status), err);
      if (err instanceof Error && err.name === "AbortError") throw err;
      throw new ProviderError(`OpenAI request failed: ${String(err)}`, true, err);
    }
  }

  async healthCheck() {
    const apiKey = config.openaiKey();
    if (!apiKey) return { healthy: false, detail: "OPENAI_API_KEY is not set." };
    try {
      await getClient(10_000).models.retrieve(config.model());
      return { healthy: true };
    } catch (err) {
      return { healthy: false, detail: err instanceof OpenAI.APIError ? `HTTP ${err.status}` : String(err) };
    }
  }
}
