# ApplyPilot AI | Field classification and answer mapping (Phase 5, items 5–6)

## Field classification (`lib/browser/mapping/classify.ts`)

Deterministic, keyword/regex-driven — never a model call. 30 categories
(`lib/browser/types.ts`'s `FIELD_CATEGORIES`): `first_name`, `last_name`, `full_name`,
`email`, `phone`, `address`, `location`, `linkedin_url`, `github_url`,
`portfolio_url`, `current_company`, `current_title`, `total_experience`,
`relevant_experience`, `education`, `graduation_year`, `current_compensation`,
`expected_compensation`, `notice_period`, `availability`, `work_authorization`,
`sponsorship`, `relocation`, `how_did_you_hear`, `technical_question`,
`behavioral_question`, `cover_letter`, `resume_upload`, `demographic_info`,
`consent`, `unknown`.

Resolution order per field: (1) an ordered, most-specific-first keyword rule against
the field's label + group + context text, (2) a `type` attribute fallback
(`type="email"`/`type="tel"`), (3) a weak heuristic for long/question-shaped
text/textarea fields (`technical_question`, low confidence), (4) `unknown`.
`demographic_info` and `consent` **require an explicit keyword match** — there is no
inference path that assigns them from weak signal, so a form never gets a sensitive
category assigned by accident.

Every classified field carries `reviewRequired: true` when its category is in
`SENSITIVE_CATEGORIES` (`demographic_info`, `consent`, `work_authorization`,
`sponsorship`) or its classification confidence is below 0.5 — both are surfaced to
the candidate in the plan preview, never silently resolved.

**"Use AI classification only for unresolved fields"**: this deterministic classifier
is the only classification step Phase 5 ships. No AI-assisted classification fallback
for low-confidence/`unknown` fields was added in this pass — see
`docs/PHASE_5_REPORT.md`'s "deferred" section for why (the instruction's own
constraint against unauthorized paid API calls made an AI classification call for
every weakly-classified field an expensive default to ship without an explicit
cost/latency budget decision; `unknown`/low-confidence fields instead flow into
`missing_information` via the answer-mapping cascade below, which is always safe,
just more conservative).

## Answer mapping (`lib/browser/mapping/answers.ts`)

Required priority order, implemented in `mapField`:

1. **Verified candidate preferences** (`Profile.preferences`) — work authorization,
   sponsorship, notice period/availability, compensation, relocation, years of
   experience. Confidence 1.0, `source: "profile_preference"`.
2. **Verified candidate profile facts** (`Profile.resume`) — name, contact info,
   current company/title, education, graduation year. Confidence 1.0,
   `source: "profile_fact"`.
3. **Context-compatible approved-answer memory, then evidence-grounded AI
   generation** — for anything free-text (`technical_question`, `behavioral_question`,
   `unknown`, `cover_letter` text boxes): delegated entirely to
   `lib/ai/screening.ts`'s existing, tested `answerScreeningQuestion()` — the exact
   same cascade and cited-fact-ID filtering Phase 4 built, generalized from the 10
   `STANDARD_SCREENING_QUESTIONS` to whatever a live form actually asks. Not
   reimplemented here.
4. **`missing_information`** — never fabricated. Returned whenever none of the above
   resolves a value (e.g. an empty preference field, no resume uploaded, or the
   generation cascade itself reports `missing_information` for a field-backed
   screening category).

**Consent is never auto-selected.** `resolveDeterministic`'s `consent` case always
returns `missing_information`, regardless of any candidate-provided value — a human
must act on every consent/legal-declaration field, every time.

**Demographic fields always require review.** The candidate's own stated preference
(`Profile.preferences.demographics`, defaulting to "Decline to self-identify" when
unset) is proposed as the answer, but `reviewRequired` is forced `true`
unconditionally — the candidate confirms it in the plan preview before it's ever
used, even when it's their own previously-declared decline.

**Work authorization and sponsorship are field-backed but still flagged for
review** — resolved verbatim from the stored preference (never generated), but
`reviewRequired: true` always, since getting either wrong has outsized consequences
for the application.

## Missing-information grouping (`lib/browser/validation/requiredFields.ts`)

`collectMissingInformation` groups every unresolved field from one inspection pass
into a single list tied to the `NEEDS_INPUT` workflow state (not a per-field
interruption) — "group related missing fields to minimize interruptions." The
existing workflow state machine is reused unchanged: `PROCESSING`/`ANALYZED`/
`DOCUMENTS_READY`/`READY_FOR_REVIEW` → `NEEDS_INPUT` edges were already present
(added in Phase 3, used by Phase 4's `runAiPipeline`); Phase 5 adds no new edge.
