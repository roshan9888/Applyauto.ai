import { z } from "zod";
import { aiConfig } from "../config";
import { ProviderError, type AiProvider, type StructuredCallParams, type StructuredCallResult } from "./types";

/**
 * Local Ollama provider — plain `fetch` against its REST API (no SDK
 * dependency). Ollama's `/api/chat` accepts a JSON Schema in `format` and
 * constrains decoding to match it; the result is still re-validated with
 * `.parse()` like every other provider before anything downstream trusts it.
 */
export class OllamaProvider implements AiProvider {
  readonly name = "ollama" as const;

  async generateStructured<S extends z.ZodTypeAny>(params: StructuredCallParams<S>): Promise<StructuredCallResult<z.infer<S>>> {
    const schema = z.toJSONSchema(params.schema, { target: "draft-2020-12" });

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), aiConfig.requestTimeoutMs());
    const onExternalAbort = () => controller.abort();
    params.signal?.addEventListener("abort", onExternalAbort);

    let res: Response;
    try {
      res = await fetch(`${aiConfig.ollamaBaseUrl()}/api/chat`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          model: params.model,
          stream: false,
          messages: [
            { role: "system", content: params.instructions },
            { role: "user", content: params.input },
          ],
          format: schema,
          options: params.maxOutputTokens ? { num_predict: params.maxOutputTokens } : undefined,
        }),
        signal: controller.signal,
      });
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError" && params.signal?.aborted) throw err;
      throw new ProviderError(`Ollama request failed — is it running at ${aiConfig.ollamaBaseUrl()}? (${String(err)})`, true, err);
    } finally {
      clearTimeout(timeout);
      params.signal?.removeEventListener("abort", onExternalAbort);
    }

    if (!res.ok) {
      const transient = res.status === 408 || res.status === 429 || res.status >= 500;
      throw new ProviderError(`Ollama request failed (${res.status}).`, transient, await res.text().catch(() => undefined));
    }
    const body = (await res.json()) as OllamaChatResponse;
    let parsed: unknown;
    try {
      parsed = JSON.parse(body.message.content);
    } catch {
      throw new ProviderError("Ollama returned content that was not valid JSON.", true);
    }
    return {
      data: params.schema.parse(parsed),
      inputTokens: body.prompt_eval_count ?? 0,
      outputTokens: body.eval_count ?? 0,
    };
  }

  async healthCheck() {
    try {
      const res = await fetch(`${aiConfig.ollamaBaseUrl()}/api/tags`, { signal: AbortSignal.timeout(5_000) });
      return res.ok ? { healthy: true } : { healthy: false, detail: `HTTP ${res.status}` };
    } catch (err) {
      return { healthy: false, detail: `Ollama unreachable at ${aiConfig.ollamaBaseUrl()}: ${String(err)}` };
    }
  }
}

type OllamaChatResponse = {
  message: { content: string };
  prompt_eval_count?: number;
  eval_count?: number;
};
