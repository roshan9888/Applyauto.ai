import type { AtsPlatform } from "../types";
import type { AtsAdapter } from "./base";
import { AshbyAdapter } from "./ashby";
import { GenericAdapter } from "./generic";
import { GreenhouseAdapter } from "./greenhouse";
import { LeverAdapter } from "./lever";
import { SmartRecruitersAdapter } from "./smartrecruiters";
import { WorkdayAdapter } from "./workday";

const REGISTRY: Record<Exclude<AtsPlatform, "unsupported">, AtsAdapter> = {
  greenhouse: new GreenhouseAdapter(),
  lever: new LeverAdapter(),
  ashby: new AshbyAdapter(),
  workday: new WorkdayAdapter(),
  smartrecruiters: new SmartRecruitersAdapter(),
  generic: new GenericAdapter(),
};

export function adapterFor(platform: AtsPlatform): AtsAdapter {
  return platform === "unsupported" ? REGISTRY.generic : REGISTRY[platform];
}

export { type AtsAdapter } from "./base";
