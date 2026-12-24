import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

type ResumeData = {
  skills?: { category: string; items: string[] }[];
  experience?: { title: string; company: string; location: string; start: string; end: string; bullets: string[] }[];
  projects?: { name: string; tech: string[]; link: string; bullets: string[] }[];
  education?: { school: string; degree: string; field: string; start: string; end: string }[];
  certifications?: string[];
  achievements?: string[];
};

/** Resume-derived sections are read-only here — PUT /api/profile only updates contact/preferences; the product requirement is to re-upload in Resume Studio, never to let the UI silently diverge from the parsed document. */
export function ResumeSections({ resume }: { resume: ResumeData }) {
  return (
    <div className="space-y-4">
      {resume.experience && resume.experience.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-medium">Employment history</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {resume.experience.map((job, i) => (
              <div key={i} className="border-l-2 border-border pl-3">
                <p className="text-sm font-medium">
                  {job.title} · {job.company}
                </p>
                <p className="text-xs text-muted-foreground">
                  {job.location} · {job.start} – {job.end || "Present"}
                </p>
                <ul className="mt-1.5 list-disc space-y-0.5 pl-4 text-sm text-muted-foreground">
                  {job.bullets.map((b, bi) => (
                    <li key={bi}>{b}</li>
                  ))}
                </ul>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {resume.skills && resume.skills.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-medium">Skills</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {resume.skills.map((group, i) => (
              <div key={i}>
                <p className="mb-1 text-xs font-medium text-muted-foreground">{group.category}</p>
                <div className="flex flex-wrap gap-1.5">
                  {group.items.map((item) => (
                    <Badge key={item} variant="secondary">
                      {item}
                    </Badge>
                  ))}
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {resume.education && resume.education.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-medium">Education</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {resume.education.map((e, i) => (
              <div key={i} className="text-sm">
                <p className="font-medium">
                  {e.degree} in {e.field}
                </p>
                <p className="text-xs text-muted-foreground">
                  {e.school} · {e.start} – {e.end}
                </p>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {resume.projects && resume.projects.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-medium">Projects</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {resume.projects.map((p, i) => (
              <div key={i} className="text-sm">
                <p className="font-medium">{p.name}</p>
                <div className="my-1 flex flex-wrap gap-1">
                  {p.tech.map((t) => (
                    <Badge key={t} variant="outline" className="text-[11px]">
                      {t}
                    </Badge>
                  ))}
                </div>
                <ul className="list-disc space-y-0.5 pl-4 text-muted-foreground">
                  {p.bullets.map((b, bi) => (
                    <li key={bi}>{b}</li>
                  ))}
                </ul>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {((resume.certifications && resume.certifications.length > 0) || (resume.achievements && resume.achievements.length > 0)) && (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-medium">Certifications & achievements</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-sm text-muted-foreground">
            {resume.certifications?.map((c, i) => <p key={`cert-${i}`}>{c}</p>)}
            {resume.achievements?.map((a, i) => <p key={`ach-${i}`}>{a}</p>)}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
