import { createHash } from "crypto";
import type { AiProviderName } from "@prisma/client";
import OpenAI from "openai";
import { config } from "../config";
import { logger } from "../log";

/**
 * Replaceable embedding interface (Phase 4's "Semantic job matching engine"
 * / "Candidate evidence retrieval"). Decision on pgvector
 * (docs/AI_ARCHITECTURE.md): **not introduced**. This app's target is a
 * single local candidate — tens to a few hundred Fact rows per owner, not a
 * corpus that needs an index. Embeddings are stored as plain JSON float
 * arrays and compared with an in-process cosine similarity below; if usage
 * ever grows to where a sequential scan over Facts is measurably slow,
 * that's the trigger to revisit pgvector, not a guess made now.
 */
export interface Embedder {
  embed(texts: string[]): Promise<number[][]>;
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length || a.length === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

const DIMENSIONS = 256;
const STOPWORDS = new Set(["the", "a", "an", "and", "or", "of", "to", "in", "on", "for", "with", "at", "by", "is", "are", "was", "were", "be", "this", "that"]);

/**
 * Deterministic, offline "hashing trick" bag-of-words embedder: every
 * token/bigram hashes into one of DIMENSIONS buckets, counted, then
 * L2-normalized. No network call, so it's what the evaluation harness and
 * every automated test use, and what the app falls back to if no
 * embeddings-capable provider is configured — approximate lexical overlap
 * rather than true semantic similarity, but reproducible and free.
 */
export class HashingEmbedder implements Embedder {
  async embed(texts: string[]): Promise<number[][]> {
    return texts.map((text) => embedOne(text));
  }
}

function embedOne(text: string): number[] {
  const vector = new Array<number>(DIMENSIONS).fill(0);
  const tokens = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t && !STOPWORDS.has(t));
  const grams = [...tokens, ...tokens.slice(1).map((t, i) => `${tokens[i]}_${t}`)];
  for (const gram of grams) {
    const bucket = createHash("sha1").update(gram).digest().readUInt32BE(0) % DIMENSIONS;
    vector[bucket] += 1;
  }
  const norm = Math.sqrt(vector.reduce((s, v) => s + v * v, 0));
  return norm > 0 ? vector.map((v) => v / norm) : vector;
}

/** Real semantic embeddings via OpenAI (`text-embedding-3-small`). Falls back to HashingEmbedder on any error so evidence retrieval degrades gracefully rather than failing the whole request. */
export class OpenAiEmbedder implements Embedder {
  async embed(texts: string[]): Promise<number[][]> {
    const apiKey = config.openaiKey();
    if (!apiKey) return new HashingEmbedder().embed(texts);
    try {
      const client = new OpenAI({ apiKey, maxRetries: 1, timeout: 30_000 });
      const res = await client.embeddings.create({ model: "text-embedding-3-small", input: texts });
      return res.data.map((d) => d.embedding);
    } catch (err) {
      logger.warn({ err: String(err) }, "OpenAI embeddings call failed — falling back to offline hashing embedder");
      return new HashingEmbedder().embed(texts);
    }
  }
}

const embedders: Partial<Record<AiProviderName, Embedder>> = {
  openai: new OpenAiEmbedder(),
  mock: new HashingEmbedder(),
};

/** Anthropic and Ollama have no embeddings path wired here yet (docs/LLM_PROVIDERS.md) — both fall back to the offline hashing embedder. */
export function getEmbedder(provider: AiProviderName): Embedder {
  return embedders[provider] ?? new HashingEmbedder();
}
