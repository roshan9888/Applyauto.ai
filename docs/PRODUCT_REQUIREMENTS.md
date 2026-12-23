# ApplyPilot AI | Product requirements

**Review draft • 23 December 2026**  
A candidate supplies individual job links, reviews an application grounded in their own facts and decides separately whether to send each one.

## Binding rules

1. Process only job posting URLs manually supplied by the candidate. A pasted list or explicitly selected CSV is a convenient way to supply individual links. Never discover additional jobs, search boards, follow recommendations or accept model-generated destinations.
2. Every final submission requires explicit human approval for that exact application and version. Starting a batch, answering a question, resuming a session and previous approvals grant no submission authority.

## Candidate journey and acceptance criteria

| ID | Candidate action | Observable result |
|---|---|---|
| R1 | Paste up to ten links or preview and confirm CSV rows | Show a result for every row. Reject board indexes, unsupported destinations and ambiguous redirects. Equivalent posting identities share one application. |
| R2 | Import a PDF or DOCX and correct parsed facts | Show the source of dates, skills, employers and metrics. Confirm a profile revision before generation. |
| R3 | Inspect a posting | Show required versus preferred skills, matching evidence, missing information and hard eligibility questions separately. Explain scores as internal estimates. |
| R4 | Review tailored documents and answers | Present a resume diff, cover letter, exact files, all answers and source references. Unsupported claims block readiness. Leave optional sensitive fields unanswered unless the candidate chooses. |
| R5 | Resolve a missing field | Ask one concrete question. Login, CAPTCHA, ambiguous consent and unsupported steps pause automation. Never infer work authorization or accept terms automatically. |
| R6 | Choose Approve and submit | Display company, role, destination, disclosures and complete reviewed content. One affirmative action authorizes one attempt. Changes, expiry or rejection return to review. No bulk approval. |
| R7 | Check history after interruption | Show confirmed, rejected or unknown with timestamp and evidence. Uncertain outcomes stay locked pending reconciliation. |
| R8 | Remove data | Provide export and deletion controls. Explain retention and that deletion cannot withdraw information already sent to an employer. |

## Proposed scope

Start with a single candidate on a local machine, Greenhouse fixtures first and Lever second. Treat Ashby as the next adapter. Workday and unfamiliar sites get manual completion until separately qualified. These are proposed priorities, not claims of compatibility. Require a direct supported link if the destination cannot be confirmed. A URL for a new job must always come from the user.

Before processing, explain which data leaves the device for model inference. Use local previews until final approval. Display any required external upload or disclosure as part of the review. Never treat a match score as permission.

## Release demonstration

Use fictional profiles and simulated employers. Import ten rows including duplicates, an unsupported site and a closed role. Edit one document, cancel another application, interrupt a worker and explicitly approve one current draft. The simulated employer should receive only the approved version once. Show the event history, blocked reasons and measured results from [the test plan](TESTING_STRATEGY.md).

**Review decisions** — Confirm local-first deployment, the initial adapters and the proposed retention windows. Neither binding rule is configurable.

