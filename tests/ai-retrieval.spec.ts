import { randomUUID } from "crypto";
import { expect, test } from "@playwright/test";
import { getCurrentOwnerId } from "../lib/owner";
import { saveProfile, emptyPreferences } from "../lib/store";
import type { Profile, ResumeData } from "../lib/types";
import { ensureCurrentProfileVersion } from "../lib/repo/profile";
import { retrieveEvidence, retrieveEvidenceForRequirements } from "../lib/ai/retrieval";
import { cosineSimilarity, HashingEmbedder } from "../lib/ai/embeddings";
import { prisma } from "../lib/db";

const resume: ResumeData = {
  name: "Taylor Candidate",
  headline: "Full-stack engineer",
  contact: { email: "taylor@example.com", phone: "", location: "Seattle, WA", linkedin: "", github: "", website: "" },
  summary: "Full-stack engineer focused on React and Node.js.",
  skills: [{ category: "Languages", items: ["TypeScript", "React", "Node.js"] }],
  experience: [{ title: "Full-stack Engineer", company: "Acme", location: "Seattle, WA", start: "2019-01", end: "present", bullets: ["Built a React dashboard used by 10,000 customers."] }],
  projects: [{ name: "Dashboard Rebuild", tech: ["React", "TypeScript"], link: "", bullets: ["Rebuilt the internal analytics dashboard in React."] }],
  education: [{ school: "Tech University", degree: "B.S.", field: "Software Engineering", start: "2015", end: "2019", details: [] }],
  certifications: [],
  achievements: ["Shipped the v2 dashboard three weeks ahead of schedule."],
};

async function makeProfile(ownerId: string): Promise<Profile> {
  const profile: Profile = {
    resume,
    resumeText: "React TypeScript Node.js full-stack dashboard",
    originalResumeId: "orig",
    baseResumeId: null,
    preferences: { ...emptyPreferences },
    answers: [{ question: "Are you comfortable with on-call rotations?", answer: "Yes, I've done on-call for 3 years.", savedAt: new Date().toISOString() }],
    updatedAt: new Date().toISOString(),
  };
  await saveProfile(profile);
  return profile;
}

test.describe("embeddings", () => {
  test("cosine similarity of a vector with itself is 1, and orthogonal vectors are 0", () => {
    expect(cosineSimilarity([1, 0], [1, 0])).toBeCloseTo(1);
    expect(cosineSimilarity([1, 0], [0, 1])).toBeCloseTo(0);
  });

  test("the offline hashing embedder gives related text higher similarity than unrelated text", async () => {
    const embedder = new HashingEmbedder();
    const [a, b, c] = await embedder.embed(["React dashboard frontend engineer", "React frontend dashboard developer", "goat farming in rural Peru"]);
    expect(cosineSimilarity(a, b)).toBeGreaterThan(cosineSimilarity(a, c));
  });
});

test.describe("candidate evidence retrieval", () => {
  test("retrieves ranked evidence from the candidate's own facts for a query", async () => {
    const ownerId = await getCurrentOwnerId();
    await makeProfile(ownerId);
    const version = await ensureCurrentProfileVersion(ownerId);

    const items = await retrieveEvidence({ ownerId, profileVersionId: version.id, query: "React TypeScript experience", limit: 3 });
    expect(items.length).toBeGreaterThan(0);
    expect(items[0].relevanceScore).toBeGreaterThanOrEqual(items.at(-1)!.relevanceScore);
    expect(items.every((i) => i.profileVersionId === version.id)).toBe(true);
  });

  test("retrieveEvidenceForRequirements returns one evidence list per requirement", async () => {
    const ownerId = await getCurrentOwnerId();
    await makeProfile(ownerId);
    const version = await ensureCurrentProfileVersion(ownerId);

    const map = await retrieveEvidenceForRequirements({ ownerId, profileVersionId: version.id, requirements: ["React", "Node.js", "Rust"] });
    expect([...map.keys()]).toEqual(["React", "Node.js", "Rust"]);
    expect(map.get("React")!.length).toBeGreaterThan(0);
  });

  test("never returns another owner's facts, even when asked for their profileVersionId directly", async () => {
    const ownerA = await getCurrentOwnerId();
    await makeProfile(ownerA);
    const versionA = await ensureCurrentProfileVersion(ownerA);

    // A second, distinct owner with no facts of their own.
    const ownerB = await prisma.user.create({ data: { authSubject: `other-${randomUUID()}` } });
    await prisma.candidateProfile.create({ data: { ownerId: ownerB.id } });

    const items = await retrieveEvidence({ ownerId: ownerB.id, profileVersionId: versionA.id, query: "React", limit: 5 });
    expect(items).toEqual([]); // ownerId is always part of the query — a foreign profileVersionId finds nothing
  });
});
