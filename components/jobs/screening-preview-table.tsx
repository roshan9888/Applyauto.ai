import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export type ScreeningAnswer = {
  question: string;
  category: string;
  answer: string;
  confidence: number;
  source: "profile_field" | "approved_memory" | "generated" | "missing_information";
  citedFactIds: string[];
  missingField?: string;
};

const SOURCE_LABEL: Record<ScreeningAnswer["source"], string> = {
  profile_field: "From your profile",
  approved_memory: "Previously approved",
  generated: "AI-generated",
  missing_information: "Missing information",
};

export function ScreeningPreviewTable({ answers }: { answers: ScreeningAnswer[] }) {
  return (
    <div>
      <p className="mb-2 text-xs text-muted-foreground">
        Preview only — these answers are not saved here. The persisted version is written when the full application pipeline prepares this job.
      </p>
      <div className="overflow-hidden rounded-md border border-border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Question</TableHead>
              <TableHead>Answer</TableHead>
              <TableHead>Source</TableHead>
              <TableHead>Confidence</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {answers.map((a) => (
              <TableRow key={a.question}>
                <TableCell className="max-w-[220px] text-sm">{a.question}</TableCell>
                <TableCell className="max-w-[220px] truncate text-sm">
                  {a.source === "missing_information" ? <Badge variant="warning">Missing — {a.missingField}</Badge> : a.answer}
                </TableCell>
                <TableCell className="text-xs text-muted-foreground">{SOURCE_LABEL[a.source]}</TableCell>
                <TableCell className="text-xs tabular-nums text-muted-foreground">{Math.round(a.confidence * 100)}%</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
