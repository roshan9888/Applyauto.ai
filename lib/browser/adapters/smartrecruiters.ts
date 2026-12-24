import { BaseAdapter, type AdapterCapabilities } from "./base";

/** Detection and safe, read-only inspection only — see workday.ts's note; the same scope split applies. */
export class SmartRecruitersAdapter extends BaseAdapter {
  readonly platform = "smartrecruiters";
  capabilities(): AdapterCapabilities {
    return {
      fixtureFillSupported: false,
      liveInspectionSupported: true,
      capabilityNote: "Detection and read-only inspection only — no fixture-mode filling implemented in Phase 5. Never claim live SmartRecruiters compatibility from fixture results alone.",
    };
  }
}
