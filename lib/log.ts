import pino from "pino";

// Structured, redacted logging (Phase 3 §7/§8). Never let an API key,
// request header or candidate PII reach a log line, even if a caller passes
// one in a logged object by mistake.
export const logger = pino({
  level: process.env.LOG_LEVEL || "info",
  redact: {
    paths: [
      "*.apiKey",
      "*.OPENAI_API_KEY",
      "*.authorization",
      "*.Authorization",
      "*.password",
      "*.email",
      "*.phone",
      "*.resumeText",
      "*.resume",
      "req.headers.authorization",
      "req.headers.cookie",
    ],
    censor: "[redacted]",
  },
  base: { service: "applypilot-ai" },
});

export function childLogger(bindings: Record<string, unknown>) {
  return logger.child(bindings);
}
