import { BaseAdapter, type AdapterCapabilities } from "./base";

export class LeverAdapter extends BaseAdapter {
  readonly platform = "lever";
  capabilities(): AdapterCapabilities {
    return {
      fixtureFillSupported: true,
      liveInspectionSupported: true,
      capabilityNote: "Full synthetic-fixture support, including Lever's type-ahead location field (handled generically by lib/agent/actions.ts's fillText suggestion-picking). Live-site filling is out of scope for Phase 5.",
    };
  }
}
