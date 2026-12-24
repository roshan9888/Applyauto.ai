"use client";

import { useState } from "react";
import { toast } from "@/components/ui/sonner";
import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { useApiFetch } from "@/components/demo/use-api-fetch";

const OUTCOMES = [
  { value: "confirmed", label: "Confirmed delivered", description: "Verified employer-side evidence proves the application went through." },
  { value: "non_delivery", label: "Verified non-delivery", description: "Verified the application never landed. Returns to Ready for Review for a fresh review + approval cycle." },
  { value: "failed", label: "Unrecoverable failure", description: "Nothing left to retry (e.g. the posting is confirmed gone)." },
] as const;

/**
 * A deliberate human verdict on one UNKNOWN attempt — this panel never
 * resolves anything automatically, and there is no "retry" option: a
 * non_delivery verdict only ever returns the application to
 * READY_FOR_REVIEW for a fresh review+approval cycle, never a direct retry
 * of the same attempt. See docs/RECONCILIATION.md.
 */
export function ReconciliationPanel({ jobId, attemptId, onChanged }: { jobId: string; attemptId: string; onChanged: () => void | Promise<void> }) {
  const apiFetch = useApiFetch();
  const [outcome, setOutcome] = useState<(typeof OUTCOMES)[number]["value"]>("confirmed");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit() {
    setBusy(true);
    try {
      const res = await apiFetch(`/api/reconciliation/${attemptId}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ outcome, notes: notes || undefined }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Could not reconcile this attempt.");
      toast.success("Reconciled", { description: `New state: ${data.state}.` });
      await onChanged();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not reconcile this attempt.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="border-warning/40">
      <CardHeader className="flex flex-row items-center gap-2">
        <AlertTriangle className="h-4 w-4 text-warning" />
        <CardTitle className="text-sm font-medium">Reconciliation required (job {jobId})</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">
          This attempt&apos;s outcome could not be confirmed automatically. No automatic process resolves this — record what you verified.
        </p>
        <RadioGroup value={outcome} onValueChange={(v) => setOutcome(v as typeof outcome)} className="space-y-2">
          {OUTCOMES.map((o) => (
            <Label key={o.value} htmlFor={`outcome-${o.value}`} className="flex cursor-pointer flex-col gap-0.5 rounded-md border border-border p-3 hover:bg-muted/50 has-[[data-state=checked]]:border-primary has-[[data-state=checked]]:bg-primary/5">
              <span className="flex items-center gap-2 text-sm font-medium">
                <RadioGroupItem value={o.value} id={`outcome-${o.value}`} />
                {o.label}
              </span>
              <span className="pl-6 text-xs text-muted-foreground">{o.description}</span>
            </Label>
          ))}
        </RadioGroup>
        <div className="space-y-1.5">
          <Label htmlFor="reconciliation-notes">Notes (optional)</Label>
          <Textarea id="reconciliation-notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="What did you verify, and how?" rows={3} />
        </div>
        <Button onClick={submit} busy={busy} disabled={busy}>
          Record outcome
        </Button>
      </CardContent>
    </Card>
  );
}
