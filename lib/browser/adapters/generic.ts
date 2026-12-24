import { BaseAdapter, type AdapterCapabilities } from "./base";

/** Fallback adapter for an unrecognized career portal — detection/inspection only, using the fully generic (accessible-role-based) FormSnapshot engine with no platform-specific assumptions. */
export class GenericAdapter extends BaseAdapter {
  readonly platform = "generic";
  capabilities(): AdapterCapabilities {
    return {
      fixtureFillSupported: false,
      liveInspectionSupported: true,
      capabilityNote: "Unrecognized ATS — generic accessible-DOM inspection only. Field discovery/classification still runs (it never assumes a specific platform), but no platform-specific heuristics apply and fixture-mode filling is not attempted.",
    };
  }
}
