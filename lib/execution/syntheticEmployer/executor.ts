import { closeSession, openSession } from "../../browser/sessions/manager";
import { classifyConfirmation } from "../confirmation";
import { syntheticEmployerFixture, type SyntheticOutcomeKey } from "./fixtures";
import type { ExecutionContext, ExecutionOutcome, Executor } from "../types";

/**
 * Phase 6 item 6D's "local synthetic-employer executor" — drives a real,
 * isolated Playwright session (lib/browser/sessions/manager.ts, the same
 * bounded-concurrency pool Phase 5's inspection sessions use) against a
 * local, in-memory fixture loaded with `page.setContent()`. There is no
 * `page.goto()` call anywhere in this file — the context's existing
 * public-address route guard is irrelevant here because no navigation to
 * any URL, public or private, ever happens. This proves the whole
 * approve -> dispatch -> confirm pipeline actually drives a browser end to
 * end, without ever being able to reach a real employer site: `outcome` is
 * fixed by which fixture key was requested, never derived from the
 * destination URL in the Review snapshot.
 */
export class SyntheticEmployerExecutor implements Executor {
  constructor(private outcome: SyntheticOutcomeKey = "confirmed") {}

  async execute(ctx: ExecutionContext): Promise<ExecutionOutcome> {
    const fixture = syntheticEmployerFixture(this.outcome);
    const session = await openSession(ctx.applicationId);
    try {
      await session.page.setContent(fixture.html);
      for (const answer of ctx.finalAnswers) {
        const locator = session.page.locator(`[name="${cssEscape(answer.fieldId)}"]`);
        if ((await locator.count()) > 0) await locator.first().fill(answer.answer).catch(() => {});
      }
      await session.page.locator("#submit-btn").click();

      const validationErrorVisible = await session.page
        .locator("#error-banner")
        .isVisible()
        .catch(() => false);
      const resultVisible = await session.page
        .locator("#result")
        .waitFor({ state: "visible", timeout: 3000 })
        .then(() => true)
        .catch(() => false);
      const resultText = resultVisible
        ? await session.page
            .locator("#result-text")
            .textContent()
            .catch(() => null)
        : null;

      return classifyConfirmation({ resultVisible, resultText, validationErrorVisible, receiptRef: fixture.receiptRef });
    } finally {
      await closeSession(session.id);
    }
  }
}

function cssEscape(value: string) {
  return value.replace(/[^a-zA-Z0-9_-]/g, "");
}
