import { route } from "@/lib/api";
import { healthCheckAll } from "@/lib/ai/gateway";
import { aiConfig, AI_TASK_TYPES } from "@/lib/ai/config";

/** Non-secret AI provider/model settings + live health (Phase 4 item 13's "model/provider settings" + "AI processing status" views). Never returns an API key. */
export const GET = route(async () => {
  const providers = await healthCheckAll();
  const tasks = AI_TASK_TYPES.map((task) => {
    const provider = aiConfig.provider(task);
    return { task, provider, model: aiConfig.model(task, provider) };
  });
  return Response.json({
    providers,
    tasks,
    fallbackEnabled: aiConfig.fallbackEnabled(),
    fallbackProviders: aiConfig.fallbackProviders(),
    dailyBudgetUsd: aiConfig.dailyBudgetUsd(),
    maxCostPerApplicationUsd: aiConfig.maxCostPerApplicationUsd(),
  });
}, "Could not load AI provider status.");
