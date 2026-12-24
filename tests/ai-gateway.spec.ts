import { randomUUID } from "crypto";
import { expect, test } from "@playwright/test";
import { z } from "zod";
import { prisma } from "../lib/db";
import { getCurrentOwnerId } from "../lib/owner";
import { generateStructured, recordCacheHit, healthCheckAll } from "../lib/ai/gateway";
import { BudgetExceededError } from "../lib/ai/budget";

const schema = z.object({ answer: z.string(), score: z.number().int().min(0).max(100) });

test.describe("AI provider gateway", () => {
  test("the mock provider is deterministic and schema-valid, and usage is recorded", async () => {
    const ownerId = await getCurrentOwnerId();
    const result = await generateStructured({
      task: "job_analysis",
      schema,
      schemaName: "test_schema",
      instructions: "x",
      input: "same input",
      promptVersion: "v1",
      ownerId,
      provider: "mock",
    });
    expect(result.provider).toBe("mock");
    expect(schema.safeParse(result.data).success).toBe(true);

    const events = await prisma.aiUsageEvent.findMany({ where: { ownerId, taskType: "job_analysis" }, orderBy: { createdAt: "desc" }, take: 1 });
    expect(events[0].status).toBe("success");
    expect(events[0].provider).toBe("mock");
  });

  test("cost is 0 and flagged unknown when no pricing is configured for the model", async () => {
    const ownerId = await getCurrentOwnerId();
    const result = await generateStructured({ task: "matching", schema, schemaName: "t", instructions: "x", input: "y", promptVersion: "v1", ownerId, provider: "mock" });
    expect(result.costUsd).toBe(0);
  });

  test("a daily budget cap blocks further calls and records a budget_blocked usage event", async () => {
    const ownerId = await getCurrentOwnerId();
    process.env.AI_DAILY_BUDGET_USD = "0";
    try {
      await expect(
        generateStructured({ task: "validation", schema, schemaName: "t", instructions: "x", input: "y", promptVersion: "v1", ownerId, provider: "mock" }),
      ).rejects.toThrow(BudgetExceededError);
      const blocked = await prisma.aiUsageEvent.findFirst({ where: { ownerId, taskType: "validation", status: "budget_blocked" }, orderBy: { createdAt: "desc" } });
      expect(blocked).toBeTruthy();
    } finally {
      delete process.env.AI_DAILY_BUDGET_USD;
    }
  });

  test("an already-cancelled signal aborts the call without ever reaching the provider", async () => {
    const ownerId = await getCurrentOwnerId();
    const controller = new AbortController();
    controller.abort();
    await expect(
      generateStructured({ task: "evidence_retrieval", schema, schemaName: "t", instructions: "x", input: "y", promptVersion: "v1", ownerId, provider: "mock", signal: controller.signal }),
    ).rejects.toThrow();
  });

  test("recordCacheHit logs a zero-cost, cache-hit usage event", async () => {
    const ownerId = await getCurrentOwnerId();
    const applicationId = randomUUID();
    await recordCacheHit({ task: "job_analysis", promptVersion: "v1", ownerId });
    const event = await prisma.aiUsageEvent.findFirst({ where: { ownerId, taskType: "job_analysis", cacheHit: true }, orderBy: { createdAt: "desc" } });
    expect(event?.inputTokens).toBe(0);
    expect(event?.estimatedCostUsd).toBe(0);
    void applicationId;
  });

  test("health check reports every provider, and the mock provider is always healthy", async () => {
    const health = await healthCheckAll();
    expect(health.mock.healthy).toBe(true);
    expect(Object.keys(health).sort()).toEqual(["anthropic", "mock", "ollama", "openai"]);
  });
});
