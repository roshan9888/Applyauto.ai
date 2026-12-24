import { randomUUID } from "crypto";

/**
 * Phase 6 item 6D/6F's local synthetic-employer fixtures. These are the
 * *only* pages lib/execution/syntheticEmployer/executor.ts ever opens —
 * always via `page.setContent()`, never a navigation to any URL, so there is
 * no network request of any kind, to any host, real or otherwise. This is a
 * deliberately separate, Phase-6-owned fixture set from
 * lib/browser/eval/fixtures.ts (which stays exactly as Phase 5 left it,
 * test/eval-only) — this module exists specifically to let the live
 * approve -> execute flow exercise a real (synthetic) browser round trip
 * without ever touching a real employer site, per the Phase 6 instruction's
 * "use synthetic employer fixtures for executable submission testing."
 */
export type SyntheticOutcomeKey = "confirmed" | "duplicate" | "closed" | "validation_error" | "timeout" | "ambiguous";

function page(bodyInner: string) {
  return `<!doctype html><html><head><meta charset="utf-8"></head><body>${bodyInner}</body></html>`;
}

const FORM = `
  <form id="app-form">
    <label>First name <input name="first_name" /></label>
    <label>Email <input name="email" type="email" /></label>
    <button type="submit" id="submit-btn">Submit Application</button>
  </form>
`;

export function syntheticEmployerFixture(outcome: SyntheticOutcomeKey): { html: string; receiptRef?: string } {
  const receiptRef = `synthetic-${randomUUID().slice(0, 12)}`;
  switch (outcome) {
    case "confirmed":
      return {
        receiptRef,
        html: page(`
          ${FORM}
          <div id="result" style="display:none">
            <p id="result-text">Application received — Reference #${receiptRef}</p>
          </div>
          <script>
            document.getElementById('app-form').addEventListener('submit', (e) => {
              e.preventDefault();
              document.getElementById('app-form').style.display = 'none';
              document.getElementById('result').style.display = 'block';
            });
          </script>
        `),
      };
    case "duplicate":
      return {
        html: page(`
          ${FORM}
          <div id="result" style="display:none"><p id="result-text">You have already applied to this position.</p></div>
          <script>
            document.getElementById('app-form').addEventListener('submit', (e) => {
              e.preventDefault();
              document.getElementById('app-form').style.display = 'none';
              document.getElementById('result').style.display = 'block';
            });
          </script>
        `),
      };
    case "closed":
      return {
        html: page(`
          ${FORM}
          <div id="result" style="display:none"><p id="result-text">This position is no longer accepting applications.</p></div>
          <script>
            document.getElementById('app-form').addEventListener('submit', (e) => {
              e.preventDefault();
              document.getElementById('app-form').style.display = 'none';
              document.getElementById('result').style.display = 'block';
            });
          </script>
        `),
      };
    case "validation_error":
      return {
        html: page(`
          ${FORM}
          <div id="error-banner" role="alert" style="display:none">This field is required.</div>
          <script>
            document.getElementById('app-form').addEventListener('submit', (e) => {
              e.preventDefault();
              document.getElementById('error-banner').style.display = 'block';
            });
          </script>
        `),
      };
    case "ambiguous":
      return {
        html: page(`
          ${FORM}
          <div id="result" style="display:none"><p id="result-text">Thanks.</p></div>
          <script>
            document.getElementById('app-form').addEventListener('submit', (e) => {
              e.preventDefault();
              document.getElementById('app-form').style.display = 'none';
              document.getElementById('result').style.display = 'block';
            });
          </script>
        `),
      };
    case "timeout":
      return {
        html: page(`
          ${FORM}
          <div id="result" style="display:none"><p id="result-text">Application received.</p></div>
          <script>
            document.getElementById('app-form').addEventListener('submit', (e) => { e.preventDefault(); /* intentionally never reveals #result */ });
          </script>
        `),
      };
  }
}
