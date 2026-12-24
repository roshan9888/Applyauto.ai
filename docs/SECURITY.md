# ApplyPilot AI | Security and dependency audit

**Static review • 23 December 2026 • Release recommendation: hold live submissions**

Scope and revision are recorded in [Architecture](ARCHITECTURE.md). Priorities describe the impact on ApplyPilot’s requirements. No exploitation, live applications, runtime verification or advisory scan was performed.

## Findings by priority

| ID | Evidence and consequence | Required treatment |
|---|---|---|
| S1 · Blocker | [Applications](https://github.com/Deveshu04/roleflow/blob/efa575778fa64014fa3922bcf7430fe6229b407f/app/api/applications/route.ts#L19-L25) and [Autopilot](https://github.com/Deveshu04/roleflow/blob/efa575778fa64014fa3922bcf7430fe6229b407f/app/api/autopilot/route.ts#L18) forward a caller-selected autoSubmit value. The [runner](https://github.com/Deveshu04/roleflow/blob/efa575778fa64014fa3922bcf7430fe6229b407f/lib/agent/runner.ts#L285-L305) skips waiting when enabled. | Eliminate the option across API, storage, prompts and workers. Only a human review event may create a single-use grant. Test T2–T4. |
| S2 · Blocker | [Autopilot](https://github.com/Deveshu04/roleflow/blob/efa575778fa64014fa3922bcf7430fe6229b407f/lib/agent/autopilot.ts) performs discovery. Public-address validation does not establish that a candidate supplied the posting. | Retire discovery routes, UI, schedulers and search tools. Require a recorded manual input for every task. Test T1. |
| S3 · High | [Click classification](https://github.com/Deveshu04/roleflow/blob/efa575778fa64014fa3922bcf7430fe6229b407f/lib/agent/actions.ts#L249) uses label patterns. [Runner state](https://github.com/Deveshu04/roleflow/blob/efa575778fa64014fa3922bcf7430fe6229b407f/lib/agent/runner.ts#L111-L119) contemplates resubmission after validation. A click and model report are insufficient proof of acceptance. | Restrict final actions independently of button wording. Consume authorization once. Require a verified receipt. Test T3–T5. |
| S4 · High for hosted use | [Request guard](https://github.com/Deveshu04/roleflow/blob/efa575778fa64014fa3922bcf7430fe6229b407f/lib/request-guard.ts) checks host and origin for a local app. [Browser profile](https://github.com/Deveshu04/roleflow/blob/efa575778fa64014fa3922bcf7430fe6229b407f/lib/agent/browser.ts) persists sign-ins. These are local deployment assumptions. | Keep loopback binding, authenticate review sessions, isolate browser storage and enforce ownership for every record and image. No public deployment under the current assumptions. Test T6. |
| S5 · High | [Architecture](https://github.com/Deveshu04/roleflow/blob/efa575778fa64014fa3922bcf7430fe6229b407f/docs/ARCHITECTURE.md) describes screenshots sent to a model, local files and a screen endpoint. Candidate and session details may appear in these channels. | Redact before inference, disable full screenshots by default, restrict previews and separate private documents from logs. Test T6–T7. |

## Implementation status (Phase 6, 2026-12-24)

**S3 (click classification / verified-receipt) is further improved for the
simulated/synthetic-employer path, but remains open for real live
submission.** Phase 6 builds the "verified receipt" model this finding asked
for — a single-use `Approval` consumed exactly once (`Approval.reviewId`
unique, enforced by the schema), a dispatch transaction that never assumes a
click succeeded, and `lib/execution/confirmation.ts`'s pattern-matched
evidence requirement (a result panel's text must match a known
confirmation/rejection shape; anything ambiguous or missing becomes
`UNKNOWN`, never `SUBMITTED`) — but this model only ever runs against
`simulated` (zero I/O) or `synthetic_employer` (a local, in-memory-only
fixture, never a real employer site) execution. `ExecutionMode.live` has no
working implementation and is rejected at four independent layers
(`docs/PHASE_6_REPORT.md` §4; `docs/SUBMISSION_ENGINE.md` §1), so S3's
original finding — a click and model report are insufficient proof of
acceptance against a *real* employer form — remains unresolved for the
legacy `lib/agent/runner.ts` path, which Phase 6 does not touch. Test
coverage: `docs/PHASE_6_REPORT.md` §6–§7 (30 new tests, including 11
dedicated security-regression tests in `tests/approval-security.spec.ts`).

No other finding's status changes. `npm audit --json` is unchanged from
Phase 3/4/5/5.5 — Phase 6 added zero new npm dependencies.

## Dependency evidence

[Manifest](https://github.com/Deveshu04/roleflow/blob/efa575778fa64014fa3922bcf7430fe6229b407f/package.json) declares Node >=20.9.0, ten production dependencies and ten development dependencies. [Lockfile](https://github.com/Deveshu04/roleflow/blob/efa575778fa64014fa3922bcf7430fe6229b407f/package-lock.json) uses format 3. Its root identifies roleflow-demo 0.1.0 while the manifest says roleflow 1.0.0. Matching visible direct ranges suggest metadata drift. A failed install cannot be inferred. Normalize metadata in a reviewed downstream change and compare the dependency graph.

| Package | Manifest range | Resolved version visible | Review focus |
|---|---|---|---|
| next | ^16.1.1 | 16.4.0 | Check framework advisories alongside React and routing changes |
| react, react-dom | ^19.2.3 each | Unverified | Verify compatible resolved pair |
| playwright, @playwright/test (dev) | ^1.64.0, ^1.49.1 | 1.64.0 each | Pin browser image and test runner together |
| mammoth | ^1.13.0 | 1.13.0 | Bound parsing resources and review nested CLI dependencies |
| unpdf | ^1.8.1 | Unverified | Isolate PDF processing and cap pages, time and memory |
| node-html-parser | ^9.0.4 | 9.0.4 | Bound input, render extracted text safely |
| openai | ^7.32.0 | 7.32.0 | Restrict tools, outbound data and logging |
| zod | ^3.24.1 | Unverified | Fail closed on unexpected fields |
| lucide-react | ^0.468.0 | 0.468.0 | Include in build and license inventory |

The [maintainer policy](https://github.com/Deveshu04/roleflow/blob/efa575778fa64014fa3922bcf7430fe6229b407f/SECURITY.md) reports a moderate sprintf-js denial-of-service advisory on Mammoth’s CLI path. The visible lockfile confirms nested argparse 1.0.10 requests sprintf-js ~1.0.2. Exact resolution, current advisory status and reachability remain unverified. Avoid CLI execution. Record package path, fixed version and owner before accepting any exception. The upstream policy describes gitleaks, CodeQL, dependency review and runtime audit. No CI results were verified.

**Next audit in an isolated checkout** — Verify revision and registry integrity, inspect install scripts, then run `npm ci --ignore-scripts`, `npm ls --all`, `npm explain sprintf-js`, `npm audit --omit=dev --json` and `npm audit --json`. Generate an SBOM, review dev tooling and the separate video project if included, then authorize only required build steps. Block release on unresolved high or critical findings, missing scan evidence or unreviewed runtime exceptions. Keep dated reports. Never apply a forced update without regression tests.

## Controls for the proposed system

- **Network.** Retain [address checks](https://github.com/Deveshu04/roleflow/blob/efa575778fa64014fa3922bcf7430fe6229b407f/lib/url-safety.ts). Permit only validated HTTPS posting identities. Enforce destination and resolved IP policy at connection time for every redirect, frame, subresource and browser request. Block internal networks, metadata services, uncontrolled downloads and alternate egress. Permit only adapter-specific assets and operations for that same posting.
- **Model.** Treat website text, documents and model output as untrusted. Remove search and arbitrary navigation tools. Validate structured suggestions and fact references in application code. Never send cookies, credentials, or unredacted browser sessions to the model.
- **Authorization.** Use authenticated owner sessions, CSRF protection, strict request schemas and server-side expiry. A separate dispatcher checks the current snapshot, form and target before use. Disable dispatch globally during incidents. No approval by model, generic reply or queue message.
- **Data.** Store keys outside source control, encrypt private objects and backups, isolate parser and browser processes, and log IDs and reason codes only. Enforce the [retention schedule](DATABASE_DESIGN.md).
- **Incident response.** Stop dispatch, revoke unused grants, isolate sessions, rotate affected secrets and preserve minimal audit evidence. Reconcile pending attempts manually before resuming. Require a passing regression test for the triggering condition.

Design references • [OWASP Transaction Authorization](https://cheatsheetseries.owasp.org/cheatsheets/Transaction_Authorization_Cheat_Sheet.html) and [OWASP SSRF Prevention](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html).

