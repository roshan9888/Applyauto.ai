"use client";

import { AlertCircle, History, MessageSquareOff, Save, User } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { useApiFetch } from "@/components/demo/use-api-fetch";
import { useDemoMode } from "@/components/demo/demo-mode-provider";
import { PageHeader } from "@/components/shell/page-header";
import { CompletenessRing } from "@/components/profile/completeness-ring";
import { ResumeSections } from "@/components/profile/resume-sections";
import { toast } from "@/components/ui/sonner";

type Contact = { name?: string; email: string; phone: string; location: string; linkedin: string; github: string; website: string };
type Preferences = {
  workAuthorization: string;
  requiresSponsorship: string;
  noticePeriod: string;
  currentCompensation: string;
  expectedCompensation: string;
  willingToRelocate: string;
  yearsOfExperience: string;
  pronouns: string;
  demographics: string;
  extraNotes: string;
};
type Profile = { resume: ({ contact: Contact; name?: string } & Record<string, unknown>) | null; preferences: Preferences; updatedAt: string };
type ProfileVersion = { id: string; revision: number; createdAt: string; verifiedAt: string | null };
type ApprovedAnswer = { id: string; question: string; answer: string; category: string; companySpecific: boolean; approvedAt: string };

const PREF_FIELDS: { key: keyof Preferences; label: string }[] = [
  { key: "workAuthorization", label: "Work authorization" },
  { key: "requiresSponsorship", label: "Requires sponsorship" },
  { key: "noticePeriod", label: "Notice period" },
  { key: "currentCompensation", label: "Current compensation" },
  { key: "expectedCompensation", label: "Expected compensation" },
  { key: "willingToRelocate", label: "Willing to relocate" },
  { key: "yearsOfExperience", label: "Years of experience" },
  { key: "pronouns", label: "Pronouns (optional)" },
];

export default function CandidateProfilePage() {
  const apiFetch = useApiFetch();
  const { resetCount } = useDemoMode();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [versions, setVersions] = useState<ProfileVersion[]>([]);
  const [answers, setAnswers] = useState<ApprovedAnswer[]>([]);
  const [contact, setContact] = useState<Contact>({ name: "", email: "", phone: "", location: "", linkedin: "", github: "", website: "" });
  const [preferences, setPreferences] = useState<Preferences | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<ApprovedAnswer | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [profileRes, versionsRes, answersRes] = await Promise.all([
        apiFetch("/api/profile", { cache: "no-store" }),
        apiFetch("/api/profile/versions", { cache: "no-store" }),
        apiFetch("/api/profile/answers", { cache: "no-store" }),
      ]);
      if (!profileRes.ok) throw new Error("Could not load your profile.");
      const profileData = await profileRes.json();
      setProfile(profileData.profile);
      setContact({ name: profileData.profile.resume?.name ?? profileData.profile.resume?.contact?.name ?? "", ...profileData.profile.resume?.contact });
      setPreferences(profileData.profile.preferences);
      const versionsData = versionsRes.ok ? await versionsRes.json() : { versions: [] };
      setVersions(versionsData.versions ?? []);
      const answersData = answersRes.ok ? await answersRes.json() : { answers: [] };
      setAnswers(answersData.answers ?? []);
      setDirty(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load your profile.");
    } finally {
      setLoading(false);
    }
  }, [apiFetch]);

  useEffect(() => {
    load();
  }, [load, resetCount]);

  // Protect unsaved edits from an accidental tab close.
  useEffect(() => {
    if (!dirty) return;
    const handler = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirty]);

  const completeness = useMemo(() => {
    if (!preferences) return 0;
    const contactFields = [contact.email, contact.phone, contact.location];
    const prefFields = [preferences.workAuthorization, preferences.noticePeriod, preferences.expectedCompensation, preferences.yearsOfExperience];
    const filled = [...contactFields, ...prefFields].filter((v) => v && v.trim().length > 0).length;
    const total = contactFields.length + prefFields.length;
    return (filled / total) * 100;
  }, [contact, preferences]);

  function updateContact(patch: Partial<Contact>) {
    setContact((c) => ({ ...c, ...patch }));
    setDirty(true);
  }
  function updatePreferences(patch: Partial<Preferences>) {
    setPreferences((p) => (p ? { ...p, ...patch } : p));
    setDirty(true);
  }

  async function handleSave() {
    setSaving(true);
    try {
      const res = await apiFetch("/api/profile", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: contact.name, contact, preferences }),
      });
      if (!res.ok) throw new Error("Could not save your profile.");
      toast.success("Profile saved — a new version will be created the next time it's used for matching or tailoring.");
      setDirty(false);
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save your profile.");
    } finally {
      setSaving(false);
    }
  }

  async function handleRevoke() {
    if (!revokeTarget) return;
    try {
      const res = await apiFetch(`/api/profile/answers/${revokeTarget.id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Could not revoke this answer.");
      setAnswers((prev) => prev.filter((a) => a.id !== revokeTarget.id));
      toast.success("Answer revoked — it will no longer be reused for future screening questions.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not revoke this answer.");
    } finally {
      setRevokeTarget(null);
    }
  }

  if (error && !profile) {
    return (
      <div>
        <PageHeader title="Candidate Profile" />
        <ErrorState description={error} onRetry={load} />
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title="Candidate Profile"
        description="Resume, preferences, screening-answer memory and version history."
        actions={
          <Button size="sm" onClick={handleSave} busy={saving} disabled={!dirty}>
            <Save className="h-3.5 w-3.5" aria-hidden />
            Save changes
          </Button>
        }
      />

      {loading ? (
        <div className="space-y-3">
          <Skeleton className="h-32 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-3">
          <div className="space-y-4 lg:col-span-2">
            <Card>
              <CardHeader className="flex-row items-center justify-between space-y-0">
                <CardTitle className="text-sm font-medium">Personal details</CardTitle>
                <CompletenessRing pct={completeness} />
              </CardHeader>
              <CardContent className="grid gap-3 sm:grid-cols-2">
                <div>
                  <Label htmlFor="name">Full name</Label>
                  <Input id="name" className="mt-1" value={contact.name ?? ""} onChange={(e) => updateContact({ name: e.target.value })} />
                </div>
                <div>
                  <Label htmlFor="email">Email</Label>
                  <Input id="email" type="email" className="mt-1" value={contact.email ?? ""} onChange={(e) => updateContact({ email: e.target.value })} />
                </div>
                <div>
                  <Label htmlFor="phone">Phone</Label>
                  <Input id="phone" className="mt-1" value={contact.phone ?? ""} onChange={(e) => updateContact({ phone: e.target.value })} />
                </div>
                <div>
                  <Label htmlFor="location">Location</Label>
                  <Input id="location" className="mt-1" value={contact.location ?? ""} onChange={(e) => updateContact({ location: e.target.value })} />
                </div>
                <div>
                  <Label htmlFor="linkedin">LinkedIn</Label>
                  <Input id="linkedin" className="mt-1" value={contact.linkedin ?? ""} onChange={(e) => updateContact({ linkedin: e.target.value })} />
                </div>
                <div>
                  <Label htmlFor="github">GitHub</Label>
                  <Input id="github" className="mt-1" value={contact.github ?? ""} onChange={(e) => updateContact({ github: e.target.value })} />
                </div>
              </CardContent>
            </Card>

            {profile?.resume ? (
              <ResumeSections resume={profile.resume as any} />
            ) : (
              <EmptyState icon={User} title="No resume on file" description="Upload a master resume in Resume Studio to populate employment history, skills, education and projects here." />
            )}
          </div>

          <div className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle className="text-sm font-medium">Job preferences</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {preferences &&
                  PREF_FIELDS.map((f) => (
                    <div key={f.key}>
                      <Label htmlFor={f.key}>{f.label}</Label>
                      <Input id={f.key} className="mt-1" value={preferences[f.key] ?? ""} onChange={(e) => updatePreferences({ [f.key]: e.target.value } as Partial<Preferences>)} />
                    </div>
                  ))}
                <div>
                  <Label htmlFor="extraNotes">Additional notes</Label>
                  <Textarea id="extraNotes" className="mt-1" rows={3} value={preferences?.extraNotes ?? ""} onChange={(e) => updatePreferences({ extraNotes: e.target.value })} />
                </div>
                {preferences?.demographics !== undefined && (
                  <p className="flex items-start gap-1.5 rounded-md bg-muted/50 px-2.5 py-2 text-xs text-muted-foreground">
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
                    Demographic information is never auto-filled into an application — it is only ever used here, with your explicit review.
                  </p>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex-row items-center gap-2 space-y-0">
                <History className="h-4 w-4 text-muted-foreground" aria-hidden />
                <CardTitle className="text-sm font-medium">Version history</CardTitle>
              </CardHeader>
              <CardContent>
                {versions.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No snapshot yet — one is created the next time this profile is used for matching or tailoring.</p>
                ) : (
                  <ul className="space-y-2">
                    {versions.map((v) => (
                      <li key={v.id} className="flex items-center justify-between text-sm">
                        <span>Revision {v.revision}</span>
                        <span className="text-xs text-muted-foreground">{new Date(v.createdAt).toLocaleDateString()}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-sm font-medium">Screening answer memory</CardTitle>
              </CardHeader>
              <CardContent>
                {answers.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No approved answers yet.</p>
                ) : (
                  <ul className="space-y-3">
                    {answers.map((a) => (
                      <li key={a.id} className="border-b border-border pb-3 last:border-0 last:pb-0">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium">{a.question}</p>
                            <p className="truncate text-xs text-muted-foreground">{a.answer}</p>
                          </div>
                          <Button variant="ghost" size="icon" className="h-7 w-7 shrink-0" aria-label="Revoke this answer" onClick={() => setRevokeTarget(a)}>
                            <MessageSquareOff className="h-3.5 w-3.5" aria-hidden />
                          </Button>
                        </div>
                        <Badge variant="outline" className="mt-1.5 text-[11px]">
                          {a.category.replace(/_/g, " ")}
                        </Badge>
                        {a.companySpecific && (
                          <Badge variant="warning" className="ml-1.5 text-[11px]">
                            company-specific
                          </Badge>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={!!revokeTarget}
        onOpenChange={(open) => !open && setRevokeTarget(null)}
        title="Revoke this answer?"
        description="It will no longer be suggested for future screening questions. This does not affect any application already submitted."
        confirmLabel="Revoke"
        destructive
        onConfirm={handleRevoke}
      />
    </div>
  );
}
