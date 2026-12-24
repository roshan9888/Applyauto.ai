import type { FactCategory } from "@prisma/client";
import { prisma } from "../db";
import { aiConfig } from "./config";
import { cosineSimilarity, getEmbedder } from "./embeddings";
import { canonicalize } from "./skills";

export type EvidenceItem = {
  factId: string;
  profileVersionId: string;
  sourceRef: string;
  relevanceScore: number;
  supportingText: string;
  category: FactCategory;
};

/**
 * Candidate evidence retrieval (Phase 4 item 4) over the immutable Fact
 * table for one ProfileVersion. Hybrid: lexical/skill-alias overlap
 * (lib/ai/skills.ts, exact and fast) blended with embedding cosine
 * similarity (lib/ai/embeddings.ts). Ownership is enforced by the query
 * itself — `ownerId` is always part of the `where`, so this can never
 * return another candidate's facts even if called with a stale/forged
 * profileVersionId.
 */
export async function retrieveEvidence(params: {
  ownerId: string;
  profileVersionId: string;
  query: string;
  categories?: FactCategory[];
  limit?: number;
}): Promise<EvidenceItem[]> {
  const facts = await prisma.fact.findMany({
    where: { ownerId: params.ownerId, profileVersionId: params.profileVersionId, ...(params.categories ? { category: { in: params.categories } } : {}) },
  });
  if (!facts.length) return [];

  const embedder = getEmbedder(aiConfig.provider("evidence_retrieval"));
  const [queryVec, ...factVecs] = await embedder.embed([params.query, ...facts.map((f) => f.claim)]);

  const queryCanonical = new Set(
    params.query
      .split(/[,;\n]| and /i)
      .map((s) => canonicalize(s.trim()))
      .filter(Boolean),
  );

  const scored = facts.map((fact, i) => {
    const semantic = cosineSimilarity(queryVec, factVecs[i]);
    const claimTokens = fact.claim
      .split(/[,;\n/]/)
      .map((s) => canonicalize(s.trim()))
      .filter(Boolean);
    const lexicalHit = claimTokens.some((t) => queryCanonical.has(t));
    const relevanceScore = Math.max(0, Math.min(1, 0.6 * semantic + (lexicalHit ? 0.4 : 0)));
    return { fact, relevanceScore };
  });

  return scored
    .sort((a, b) => b.relevanceScore - a.relevanceScore)
    .slice(0, params.limit ?? 5)
    .map(({ fact, relevanceScore }) => ({
      factId: fact.id,
      profileVersionId: fact.profileVersionId,
      sourceRef: fact.sourceRef,
      relevanceScore: Number(relevanceScore.toFixed(3)),
      supportingText: fact.claim,
      category: fact.category,
    }));
}

/** Retrieves evidence for each requirement independently — what lib/ai/matching.ts and the resume/cover-letter/screening generators consume. */
export async function retrieveEvidenceForRequirements(params: {
  ownerId: string;
  profileVersionId: string;
  requirements: string[];
  categories?: FactCategory[];
  limitPerRequirement?: number;
}): Promise<Map<string, EvidenceItem[]>> {
  const entries = await Promise.all(
    params.requirements.map(
      async (requirement) =>
        [
          requirement,
          await retrieveEvidence({
            ownerId: params.ownerId,
            profileVersionId: params.profileVersionId,
            query: requirement,
            categories: params.categories,
            limit: params.limitPerRequirement ?? 3,
          }),
        ] as const,
    ),
  );
  return new Map(entries);
}
