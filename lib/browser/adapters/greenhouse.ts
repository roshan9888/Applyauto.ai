import { BaseAdapter, type AdapterCapabilities } from "./base";

export class GreenhouseAdapter extends BaseAdapter {
  readonly platform = "greenhouse";
  capabilities(): AdapterCapabilities {
    return {
      fixtureFillSupported: true,
      liveInspectionSupported: true,
      capabilityNote: "Full synthetic-fixture support (field discovery, classification, answer mapping, fixture-mode filling). Live-site filling is out of scope for Phase 5 — inspection only against real postings.",
    };
  }
}
