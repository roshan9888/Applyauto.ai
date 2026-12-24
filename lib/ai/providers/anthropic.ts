import { z } from "zod";
import { UserFacingError } from "../../ai";
import { aiConfig } from "../config";
import { ProviderError, type AiProvider, type StructuredCallParams, type StructuredCallResult } from "./types";

/**
 * Anthropic Claude provider — plain `fetch` against the Messages API rather
 * than the `@anthropic-ai/sdk` package, so Phase 4 adds zero new runtime
 * dependencies (docs/AI_ARCHITECTURE.md's dependency-minimalism note).
 * Structured output uses a single forced tool call: Claude has no
 * `response_format: json_schema` equivalent to OpenAI's, but a tool with
 * `input_schema` set to the Zod schema's JSON Schema, and `tool_choice`
 * forcing that exact tool, is Anthropic's documented structured-output
 * pattern and gives the same guarantee — the model must emit arguments
 * shaped like the schema, which is then re-validated with `.parse()`
 * before anything downstream trusts it.
 */
export class AnthropicProvider implements AiProvider {
  readonly name = "anthropic" as const;

  async generateStructured<S extends z.ZodTypeAny>(params: StructuredCallParams<S>): Promise<StructuredCallResult<z.infer<S>>> {
    const apiKey = aiConfig.anthropicKey();
    if (!apiKey) throw new UserFacingError("ANTHROPIC_API_KEY is not set. Add it to .env.local to use the anthropic provider.");

    const toolName = params.schemaName.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 64) || "structured_output";
    const inputSchema = z.toJSONSchema(params.schema, { target: "draft-2020-12" });

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), aiConfig.requestTimeoutMs());
    const onExternalAbort = () => controller.abort();
    params.signal?.addEventListener("abort", onExternalAbort);

    let res: Response;
    try {
      res = await fetch(`${aiConfig.anthropicBaseUrl()}/v1/messages`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model: params.model,
          max_tokens: params.maxOutputTokens ?? 4096,
          system: params.instructions,
          messages: [{ role: "user", content: params.input }],
          tools: [{ name: toolName, description: `Return ${params.schemaName} as structured arguments.`, input_schema: inputSchema }],
          tool_choice: { type: "tool", name: toolName },
        }),
        signal: controller.signal,
      });
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError" && params.signal?.aborted) throw err;
      throw new ProviderError(`Anthropic request failed: ${String(err)}`, true, err);
    } finally {
      clearTimeout(timeout);
      params.signal?.removeEventListener("abort", onExternalAbort);
    }

    if (!res.ok) {
      const transient = res.status === 408 || res.status === 429 || res.status >= 500;
      throw new ProviderError(`Anthropic request failed (${res.status}).`, transient, await res.text().catch(() => undefined));
    }
    const body = (await res.json()) as AnthropicMessageResponse;
    const toolUse = body.content.find((b): b is AnthropicToolUseBlock => b.type === "tool_use" && b.name === toolName);
    if (!toolUse) throw new ProviderError("Anthropic did not return the expected tool call.", true);

    return {
      data: params.schema.parse(toolUse.input),
      inputTokens: body.usage?.input_tokens ?? 0,
      outputTokens: body.usage?.output_tokens ?? 0,
    };
  }

  async healthCheck() {
    const apiKey = aiConfig.anthropicKey();
    if (!apiKey) return { healthy: false, detail: "ANTHROPIC_API_KEY is not set." };
    try {
      const res = await fetch(`${aiConfig.anthropicBaseUrl()}/v1/models`, {
        headers: { "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
        signal: AbortSignal.timeout(10_000),
      });
      return res.ok ? { healthy: true } : { healthy: false, detail: `HTTP ${res.status}` };
    } catch (err) {
      return { healthy: false, detail: String(err) };
    }
  }
}

type AnthropicToolUseBlock = { type: "tool_use"; id: string; name: string; input: unknown };
type AnthropicMessageResponse = {
  content: ({ type: "text"; text: string } | AnthropicToolUseBlock)[];
  usage?: { input_tokens: number; output_tokens: number };
};
