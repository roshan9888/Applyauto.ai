# ApplyPilot AI | LLM providers

**Phase 4 • 24 December 2026**

Four providers implement `lib/ai/providers/types.ts`'s `AiProvider` interface
(`generateStructured`, `healthCheck`). Every agent calls through
`lib/ai/gateway.ts`'s `generateStructured()` — never a provider class directly —
so switching providers, per task, is a config change, not a code change.

## Configuration

Set per-task via `AI_PROVIDER_<TASK>` (e.g. `AI_PROVIDER_RESUME_TAILORING=anthropic`),
falling back to `AI_PROVIDER_DEFAULT`, falling back to `openai`. Task names
(`lib/ai/config.ts`'s `AI_TASK_TYPES`): `job_analysis`, `matching`,
`evidence_retrieval`, `resume_tailoring`, `cover_letter`, `screening_answer`,
`validation`. Models follow the same pattern (`AI_MODEL_<TASK>`, falling back to
`OPENAI_MODEL`/`ANTHROPIC_MODEL`/`OLLAMA_MODEL`, falling back to a built-in
per-provider default — never a hardcoded price, only a default *model name*,
which is not the same thing CLAUDE.md's "never hardcode model pricing" rule covers).

Fallback providers are opt-in on two independent settings, both required:
`AI_FALLBACK_ENABLED=true` **and** `AI_FALLBACK_PROVIDERS=anthropic,ollama` (a
comma list). Neither alone activates fallback — this is deliberate ("allow
fallback providers only when explicitly configured and authorized for the
candidate's data").

## openai (`lib/ai/providers/openai.ts`)

Reuses the existing `openai` npm package and the same `responses.parse` +
`openai/helpers/zod`'s `zodTextFormat` pattern `lib/ai.ts`'s pre-Phase-4
`structured()` helper already used — "reuse existing OpenAI integration where
appropriate." The gateway owns retries (`maxRetries: 0` at the client level), and
an optional `reasoningEffort` (`"none"|"low"|"medium"|"high"`) passes through to
preserve `tailorResume()`'s original `effort: "medium"` quality setting. Health
check calls `models.retrieve(config.model())`.

## anthropic (`lib/ai/providers/anthropic.ts`)

Plain `fetch` against `https://api.anthropic.com/v1/messages` (`ANTHROPIC_BASE_URL`
overridable) using forced tool-use for structured output
(`tool_choice: {type:"tool", name}`, `input_schema` set to the Zod schema's
JSON Schema via `z.toJSONSchema`). **No `@anthropic-ai/sdk` dependency** — a
deliberate dependency-minimalism decision: one more HTTP call didn't justify a new
package for a provider only activated behind an explicit opt-in fallback flag.
`AbortController` plus the configured request timeout, with the caller's own
`AbortSignal` passed through. Health check hits `/v1/models`.

## ollama (`lib/ai/providers/ollama.ts`)

Plain `fetch` against `http://127.0.0.1:11434` (`OLLAMA_BASE_URL` overridable) —
the local, self-hosted option, useful if a candidate wants zero data leaving their
machine for AI tasks. Structured output via `/api/chat`'s `format` parameter (a
JSON Schema), same no-SDK rationale as Anthropic. Health check hits `/api/tags`.

## mock (`lib/ai/providers/mock.ts`)

**Every automated test and the evaluation harness uses only this provider** —
`tests/global-setup.ts` sets `AI_PROVIDER_DEFAULT=mock` globally, which is what
makes "no paid API calls without explicit approval" true of the whole test suite,
not just a convention someone has to remember.

It is generic, not per-agent: given any Zod schema, it converts to JSON Schema
(`z.toJSONSchema`) and recursively synthesizes a schema-valid value — strings as
2–5 space-joined words from a fixed vocabulary (deliberately never containing a
digit, so the validation layer's numeric-metric check never fires on mock noise),
integers/numbers within any stated bounds, enums/consts picked directly, arrays
sized within `minItems`/`maxItems`, objects filled recursively. It is seeded via a
SHA-256 hash of `schemaName::instructions::input` through a small xorshift32 PRNG,
so the same call is reproducible and a changed input produces different output —
verified with a standalone deterministic/input-sensitivity smoke test during
development.

**What it is not**: it does not read or understand the job description, resume,
or any other input content — it cannot correctly extract "Python" from a posting
that mentions Python, because it never looks at the posting at all. This is why
every test and the evaluation harness strictly separate "plumbing" assertions
(caching, persistence, workflow transitions, ownership, usage-event recording —
all meaningful with the mock) from "content correctness" assertions (which, where
genuinely needed, call a pure deterministic function like `computeMatch()`
directly with a hand-authored fixture, never through a mock-backed LLM call). See
`docs/AI_EVALUATION.md`'s "Mock vs. real" section for the full rationale — it is a
standing design principle for any future AI test in this codebase, not a one-off.

## Health and status

`GET /api/ai/health` (`app/api/ai/health/route.ts`) returns every provider's
`healthCheck()` result plus the current task→provider/model mapping and budget
caps — never an API key, only a boolean/short detail string. Also folded into
`GET /api/ready`'s payload (`lib/health.ts`) as `aiProviders`, informational only:
an unreachable Anthropic/Ollama never flips the route's overall `ready` boolean
false, since those are optional fallback providers, not required infrastructure
like Postgres/Redis.
