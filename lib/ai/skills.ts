/**
 * Skill normalization + technology aliases (Phase 4's "Semantic job matching
 * engine"). Deterministic and dependency-free on purpose — exact/alias
 * matching must be reproducible without any model call.
 */

const ALIAS_GROUPS: string[][] = [
  ["javascript", "js", "ecmascript"],
  ["typescript", "ts"],
  ["node.js", "node", "nodejs"],
  ["react", "react.js", "reactjs"],
  ["next.js", "nextjs", "next"],
  ["postgresql", "postgres", "psql", "pg"],
  ["python", "py"],
  ["kubernetes", "k8s"],
  ["amazon web services", "aws"],
  ["google cloud platform", "gcp", "google cloud"],
  ["microsoft azure", "azure"],
  ["continuous integration", "ci", "ci/cd", "continuous integration/continuous deployment"],
  ["machine learning", "ml"],
  ["artificial intelligence", "ai"],
  ["natural language processing", "nlp"],
  ["user interface", "ui"],
  ["user experience", "ux"],
  ["application programming interface", "api"],
  ["representational state transfer", "rest", "restful"],
  ["structured query language", "sql"],
  ["golang", "go"],
  ["c#", "csharp", "c sharp"],
  ["c++", "cpp"],
  ["objective-c", "objective c", "objc"],
  ["relational database management system", "rdbms"],
  ["large language model", "llm", "large language models", "llms"],
];

const CANONICAL_BY_ALIAS = new Map<string, string>();
for (const group of ALIAS_GROUPS) {
  const canonical = group[0];
  for (const alias of group) CANONICAL_BY_ALIAS.set(normalize(alias), canonical);
}

export function normalize(skill: string): string {
  return skill
    .toLowerCase()
    .trim()
    .replace(/[\s_-]+/g, " ")
    .replace(/[^\w.#+/ ]/g, "");
}

/** Resolves a skill string to its canonical form, so "JS", "js" and "JavaScript" all compare equal. */
export function canonicalize(skill: string): string {
  const n = normalize(skill);
  return CANONICAL_BY_ALIAS.get(n) ?? n;
}

export function skillsEqual(a: string, b: string): boolean {
  return canonicalize(a) === canonicalize(b);
}

/**
 * Exact + alias matching between a job's required/preferred skills and the
 * candidate's. Returns the matched canonical skills, the candidate skills
 * that didn't match anything required (transferable-skill candidates) and
 * the requirements nothing matched.
 */
export function matchSkills(requiredSkills: string[], candidateSkills: string[]) {
  const candidateCanonical = new Map(candidateSkills.map((s) => [canonicalize(s), s]));
  const matched: { requirement: string; candidateSkill: string }[] = [];
  const missing: string[] = [];
  for (const requirement of requiredSkills) {
    const hit = candidateCanonical.get(canonicalize(requirement));
    if (hit) matched.push({ requirement, candidateSkill: hit });
    else missing.push(requirement);
  }
  const matchedCandidateCanonical = new Set(matched.map((m) => canonicalize(m.candidateSkill)));
  const unmatchedCandidateSkills = candidateSkills.filter((s) => !matchedCandidateCanonical.has(canonicalize(s)));
  return { matched, missing, unmatchedCandidateSkills };
}
