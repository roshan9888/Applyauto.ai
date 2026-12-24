import { BaseAdapter, type AdapterCapabilities } from "./base";

export class AshbyAdapter extends BaseAdapter {
  readonly platform = "ashby";
  capabilities(): AdapterCapabilities {
    return {
      fixtureFillSupported: true,
      liveInspectionSupported: true,
      capabilityNote: "Full synthetic-fixture support, including Ashby's custom combobox/multi-select components (handled generically by lib/agent/actions.ts's pickFromCombobox). Live-site filling is out of scope for Phase 5.",
    };
  }
}
