import { BaseAdapter, type AdapterCapabilities } from "./base";

/**
 * Detection and safe, read-only inspection only (item 3's explicit scope
 * split). Workday's multi-step, iframe-heavy, account-gated application
 * flow is not given fixture-fill support in Phase 5 — "report unsupported
 * capabilities explicitly," not implied compatibility.
 */
export class WorkdayAdapter extends BaseAdapter {
  readonly platform = "workday";
  capabilities(): AdapterCapabilities {
    return {
      fixtureFillSupported: false,
      liveInspectionSupported: true,
      capabilityNote: "Detection and read-only inspection only. Workday typically requires account creation/sign-in before the application form itself is reachable; Phase 5 does not create accounts or fill Workday forms, fixture or live. Candidates complete Workday applications manually.",
    };
  }
}
