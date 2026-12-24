"use client";

import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

const MODES = [
  { value: "simulated", title: "Simulated", description: "Zero external I/O of any kind — the outcome is synthesized locally." },
  { value: "synthetic_employer", title: "Synthetic employer", description: "Drives a real, isolated headless browser session against a local-only fixture page — never a real employer site." },
] as const;

/** live is never a selectable option — not disabled, not shown at all. */
export function ApprovalModePicker({ value, onChange }: { value: "simulated" | "synthetic_employer"; onChange: (v: "simulated" | "synthetic_employer") => void }) {
  return (
    <RadioGroup value={value} onValueChange={(v) => onChange(v as "simulated" | "synthetic_employer")} className="grid gap-2 sm:grid-cols-2">
      {MODES.map((mode) => (
        <Label
          key={mode.value}
          htmlFor={`mode-${mode.value}`}
          className={cn(
            "flex cursor-pointer flex-col gap-1 rounded-md border border-border p-3 transition-colors hover:bg-muted/50",
            value === mode.value && "border-primary bg-primary/5",
          )}
        >
          <span className="flex items-center gap-2 text-sm font-medium">
            <RadioGroupItem value={mode.value} id={`mode-${mode.value}`} />
            {mode.title}
          </span>
          <span className="pl-6 text-xs text-muted-foreground">{mode.description}</span>
        </Label>
      ))}
    </RadioGroup>
  );
}
