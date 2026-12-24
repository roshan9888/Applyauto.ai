import { FileText, ShieldCheck } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";

type FinalAnswer = { fieldId: string; question: string; category?: string; answer: string };
type DocumentRef = { kind: string; objectRef: string };
type ConsentSelection = { fieldId: string; question: string; answer: string };

export type ReviewSnapshot = {
  id: string;
  applicationId: string;
  planVersion: number;
  destination: string;
  finalAnswers: FinalAnswer[];
  documentRefs: DocumentRef[];
  consentSelections: ConsentSelection[];
  payloadDigest: string;
  createdAt: string;
};

/** Renders the immutable Review snapshot exactly as approved — never a live view of the current form. */
export function ReviewSummary({ review }: { review: ReviewSnapshot }) {
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2">
          <CardTitle className="text-sm font-medium">Snapshot</CardTitle>
          <Badge variant="outline">plan v{review.planVersion}</Badge>
        </CardHeader>
        <CardContent className="grid gap-2 text-sm">
          <div className="flex justify-between gap-4">
            <span className="text-muted-foreground">Destination</span>
            <span className="max-w-[60%] truncate text-right font-mono text-xs">{review.destination}</span>
          </div>
          <div className="flex justify-between gap-4">
            <span className="text-muted-foreground">Payload digest</span>
            <span className="font-mono text-xs">{review.payloadDigest}</span>
          </div>
          <div className="flex justify-between gap-4">
            <span className="text-muted-foreground">Snapshotted</span>
            <span>{new Date(review.createdAt).toLocaleString()}</span>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm font-medium">Answers to be submitted ({review.finalAnswers.length})</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {review.finalAnswers.map((a, i) => (
            <div key={a.fieldId ?? i}>
              {i > 0 && <Separator className="mb-3" />}
              <p className="text-sm font-medium">{a.question}</p>
              <p className="text-sm text-muted-foreground">{a.answer}</p>
              {a.category ? <Badge variant="secondary" className="mt-1">{a.category}</Badge> : null}
            </div>
          ))}
          {review.finalAnswers.length === 0 ? <p className="text-sm text-muted-foreground">No answers recorded.</p> : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm font-medium">Documents</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {review.documentRefs.map((d, i) => (
            <div key={i} className="flex items-center gap-2 text-sm">
              <FileText className="h-4 w-4 text-muted-foreground" />
              <span className="capitalize">{d.kind.replace(/_/g, " ")}</span>
              <span className="truncate font-mono text-xs text-muted-foreground">{d.objectRef}</span>
            </div>
          ))}
          {review.documentRefs.length === 0 ? <p className="text-sm text-muted-foreground">No documents attached.</p> : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm font-medium">Consent</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {review.consentSelections.map((c, i) => (
            <div key={c.fieldId ?? i} className="flex items-start gap-2 text-sm">
              <ShieldCheck className="mt-0.5 h-4 w-4 text-muted-foreground" />
              <div>
                <p>{c.question}</p>
                <p className="text-muted-foreground">{c.answer}</p>
              </div>
            </div>
          ))}
          {review.consentSelections.length === 0 ? <p className="text-sm text-muted-foreground">No consent selections recorded.</p> : null}
        </CardContent>
      </Card>
    </div>
  );
}
