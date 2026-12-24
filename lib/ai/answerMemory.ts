import type { Prisma } from "@prisma/client";
import { prisma } from "../db";
import { getEmbedder, cosineSimilarity } from "./embeddings";
import { aiConfig } from "./config";

export function normalizeQuestion(question: string): string {
  return question.toLowerCase().trim().replace(/[^\w\s]/g, "").replace(/\s+/g, " ");
}

/**
 * Persistent approved-answer memory (Phase 4 item 9). Distinct from Fact:
 * a Fact is raw evidence, this is a specific, candidate-approved phrasing
 * for a specific question. `companySpecific` answers are only ever
 * returned for the same `companyName` — "Never reuse company-specific
 * answers for unrelated companies without adaptation and review" — and
 * are still surfaced to the caller as `needsAdaptationReview: true` even
 * then, since reuse always deserves a glance before resubmission.
 */
export async function findSimilarApprovedAnswers(params: {
  ownerId: string;
  question: string;
  category?: string;
  company?: string;
  limit?: number;
}): Promise<{ id: string; question: string; answer: string; category: string; companySpecific: boolean; similarity: number; needsAdaptationReview: boolean }[]> {
  const now = new Date();
  const candidates = await prisma.approvedAnswer.findMany({
    where: {
      ownerId: params.ownerId,
      revokedAt: null,
      OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      ...(params.category ? { category: params.category } : {}),
    },
  });
  // A company-specific answer only ever comes back for the same company.
  const eligible = candidates.filter((c) => !c.companySpecific || (params.company && c.companyName === params.company));
  if (!eligible.length) return [];

  const embedder = getEmbedder(aiConfig.provider("evidence_retrieval"));
  const [queryVec, ...candidateVecs] = await embedder.embed([params.question, ...eligible.map((c) => c.question)]);
  const normalizedQuery = normalizeQuestion(params.question);

  return eligible
    .map((c, i) => {
      const semantic = cosineSimilarity(queryVec, candidateVecs[i]);
      const exact = c.normalizedQuestion === normalizedQuery ? 0.3 : 0;
      return { c, similarity: Math.max(0, Math.min(1, semantic + exact)) };
    })
    .sort((a, b) => b.similarity - a.similarity)
    .slice(0, params.limit ?? 3)
    .map(({ c, similarity }) => ({
      id: c.id,
      question: c.question,
      answer: c.answer,
      category: c.category,
      companySpecific: c.companySpecific,
      similarity: Number(similarity.toFixed(3)),
      needsAdaptationReview: c.companySpecific,
    }));
}

export async function approveAnswer(params: {
  ownerId: string;
  question: string;
  answer: string;
  category: string;
  companySpecific?: boolean;
  companyName?: string;
  profileVersionId?: string;
  expiresAt?: Date;
  context?: Prisma.InputJsonValue;
}) {
  return prisma.approvedAnswer.create({
    data: {
      ownerId: params.ownerId,
      question: params.question,
      normalizedQuestion: normalizeQuestion(params.question),
      answer: params.answer,
      category: params.category,
      companySpecific: params.companySpecific ?? false,
      companyName: params.companyName,
      profileVersionId: params.profileVersionId,
      expiresAt: params.expiresAt,
      context: params.context,
    },
  });
}

export async function listApprovedAnswers(ownerId: string) {
  return prisma.approvedAnswer.findMany({ where: { ownerId, revokedAt: null }, orderBy: { approvedAt: "desc" } });
}

export async function reviseApprovedAnswer(ownerId: string, id: string, changes: { answer?: string; category?: string; expiresAt?: Date | null }) {
  const existing = await prisma.approvedAnswer.findFirst({ where: { id, ownerId } });
  if (!existing) throw new Error("Approved answer not found.");
  return prisma.approvedAnswer.update({ where: { id }, data: changes });
}

export async function revokeApprovedAnswer(ownerId: string, id: string) {
  const existing = await prisma.approvedAnswer.findFirst({ where: { id, ownerId } });
  if (!existing) throw new Error("Approved answer not found.");
  return prisma.approvedAnswer.update({ where: { id }, data: { revokedAt: new Date() } });
}

export async function deleteApprovedAnswer(ownerId: string, id: string) {
  const existing = await prisma.approvedAnswer.findFirst({ where: { id, ownerId } });
  if (!existing) return { deleted: false };
  await prisma.approvedAnswer.delete({ where: { id } });
  return { deleted: true };
}
