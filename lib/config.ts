import path from "path";

export const config = {
  openaiKey: () => process.env.OPENAI_API_KEY?.trim() || "",
  model: () => process.env.OPENAI_MODEL?.trim() || "gpt-5.5",
  agentModel: () =>
    process.env.OPENAI_AGENT_MODEL?.trim() || process.env.OPENAI_MODEL?.trim() || "gpt-5.5",
  // chrome | msedge | chromium
  browserChannel: () => process.env.BROWSER_CHANNEL?.trim() || "chrome",
  headless: () => process.env.HEADLESS === "true",
  maxAgentSteps: () => Number(process.env.AGENT_MAX_STEPS || 40),
  maxRunTokens: () => Number(process.env.AGENT_MAX_RUN_TOKENS || 150_000),
  // Phase 3 hardening: even an approved final submit click is held back
  // until the verified-receipt dispatch model (Phase 5/6, see
  // docs/DATABASE_DESIGN.md's transition rules 4-6) exists. Flip only once
  // that model is in place.
  liveSubmissionEnabled: () => process.env.LIVE_SUBMISSION_ENABLED === "true",
  // turbopackIgnore keeps private data out of build file tracing.
  dataDir: () => process.env.ROLEFLOW_DATA_DIR?.trim() || path.join(/* turbopackIgnore: true */ process.cwd(), "data"),
  // Phase 5 — isolated browser-automation sessions (lib/browser/sessions).
  // Distinct from AGENT_MAX_STEPS/the live runner: these bound the new,
  // separate inspection/fixture-filling sessions, never the live approval-
  // gated runner in lib/agent/runner.ts.
  browserSessionTimeoutMs: () => Number(process.env.BROWSER_SESSION_TIMEOUT_MS || 120_000),
  browserMaxConcurrentSessions: () => Number(process.env.BROWSER_MAX_CONCURRENT_SESSIONS || 3),
};

export const dataPath = (...parts: string[]) => path.join(config.dataDir(), ...parts);
