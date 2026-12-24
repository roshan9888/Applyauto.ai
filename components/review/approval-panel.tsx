"use client";

import { useState } from "react";
import Link from "next/link";
import { CheckCircle2, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { toast } from "@/components/ui/sonner";
import { ApprovalModePicker } from "@/components/review/mode-picker";
import { ExecutionModeBadge } from "@/components/ui/status-badge";
import { useApiFetch } from "@/components/demo/use-api-fetch";

export type ApprovalInfo = {
  approval: { id: string; mode: "simulated" | "synthetic_employer" | "live"; expiresAt: string; revokedAt: string | null; consumedAt: string | null };
  validity: "valid" | "expired" | "revoked" | "consumed";
} | null;

const VALIDITY_LABEL: Record<NonNullable<ApprovalInfo>["validity"], string> = {
  valid: "Valid",
  expired: "Expired",
  revoked: "Revoked",
  consumed: "Consumed",
};

/**
 * The one place a candidate grants/revokes/executes approval from the new
 * Review Center UI. Every call here goes through the exact same
 * grantApproval/revokeApproval/dispatchAttempt routes the legacy UI used —
 * this component adds no new authorization path of its own.
 */
export function ApprovalPanel({
  jobId,
  reviewId,
  payloadDigest,
  approval,
  onChanged,
}: {
  jobId: string;
  reviewId: string;
  payloadDigest: string;
  approval: ApprovalInfo;
  onChanged: () => void | Promise<void>;
}) {
  const apiFetch = useApiFetch();
  const [mode, setMode] = useState<"simulated" | "synthetic_employer">("simulated");
  const [busy, setBusy] = useState(false);
  const [revokeOpen, setRevokeOpen] = useState(false);

  const hasActiveApproval = approval && approval.validity === "valid";

  async function grant() {
    setBusy(true);
    try {
      const res = await apiFetch(`/api/jobs/${jobId}/approve`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ reviewId, payloadDigest, mode }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Could not grant approval.");
      toast.success("Approval granted", { description: `Mode: ${mode === "simulated" ? "Simulated" : "Synthetic employer"}.` });
      await onChanged();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not grant approval.");
    } finally {
      setBusy(false);
    }
  }

  async function execute() {
    if (!approval) return;
    setBusy(true);
    try {
      const res = await apiFetch(`/api/jobs/${jobId}/execute`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ approvalId: approval.approval.id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Execution failed.");
      toast.success("Execution dispatched", { description: `New state: ${data.state}.` });
      await onChanged();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Execution failed.");
    } finally {
      setBusy(false);
    }
  }

  async function revoke() {
    if (!approval) return;
    setBusy(true);
    try {
      const res = await apiFetch(`/api/jobs/${jobId}/approve`, {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ approvalId: approval.approval.id, reason: "revoked from Review Center" }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Could not revoke approval.");
      toast.success("Approval revoked");
      await onChanged();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not revoke approval.");
    } finally {
      setBusy(false);
      setRevokeOpen(false);
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle className="text-sm font-medium">Approval</CardTitle>
        {approval ? (
          <div className="flex items-center gap-2">
            <ExecutionModeBadge mode={approval.approval.mode} />
            <Badge variant={approval.validity === "valid" ? "success" : approval.validity === "expired" ? "warning" : "secondary"}>
              {VALIDITY_LABEL[approval.validity]}
            </Badge>
          </div>
        ) : null}
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex items-start gap-2 rounded-md border border-warning/40 bg-warning/5 p-3 text-xs text-muted-foreground">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
          <span>
            Every mode here runs with zero real-world I/O against an actual employer. &quot;Simulated&quot; performs no network or browser action at all; &quot;Synthetic
            employer&quot; drives an isolated local browser session against an in-memory fixture page only. Live submission is never offered and stays disabled.
          </span>
        </div>

        {approval && approval.validity === "consumed" ? (
          <div className="flex items-start gap-2 rounded-md border border-success/40 bg-success/5 p-3 text-xs text-muted-foreground">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" />
            <span>
              This approval was already consumed by a dispatched attempt — the application has moved on. See the{" "}
              <Link href="/applications" className="font-medium text-foreground underline underline-offset-2">
                Application Tracker
              </Link>{" "}
              for its outcome.
            </span>
          </div>
        ) : approval && approval.validity === "valid" ? (
          <div className="flex flex-wrap gap-2">
            <Button onClick={execute} busy={busy} disabled={busy}>
              Execute
            </Button>
            <Button variant="outline" onClick={() => setRevokeOpen(true)} disabled={busy}>
              Revoke approval
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            <ApprovalModePicker value={mode} onChange={setMode} />
            <Button onClick={grant} busy={busy} disabled={busy}>
              Grant approval
            </Button>
          </div>
        )}
      </CardContent>

      <ConfirmDialog
        open={revokeOpen}
        onOpenChange={setRevokeOpen}
        title="Revoke this approval?"
        description="The candidate will need to grant a fresh approval before this application can be dispatched again."
        confirmLabel="Revoke approval"
        destructive
        onConfirm={revoke}
      />
    </Card>
  );
}
