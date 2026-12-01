/**
 * Inbound document → patient + checklist item matching.
 * Heuristic matcher always runs (offline-safe); the AI matcher is tried first
 * when a key is configured. Either way the result is only a SUGGESTION that a
 * staff member confirms, reassigns, or dismisses.
 */
import { aiJSON } from "./ai";

export type DocType = "CLEARANCE" | "HP" | "PRIOR_AUTH_APPROVAL" | "PRIOR_AUTH_DENIAL" | "OTHER";

export const DOC_TYPE_LABEL: Record<DocType, string> = {
  CLEARANCE: "PCP clearance",
  HP: "History & physical",
  PRIOR_AUTH_APPROVAL: "Prior-auth approval",
  PRIOR_AUTH_DENIAL: "Prior-auth denial",
  OTHER: "Other",
};

export const DOC_TYPE_ITEM: Record<DocType, string | null> = {
  CLEARANCE: "pcp_clearance",
  HP: "hp_on_file",
  PRIOR_AUTH_APPROVAL: "prior_auth",
  PRIOR_AUTH_DENIAL: null, // never auto-completes anything; flags for staff
  OTHER: null,
};

export type Candidate = { id: string; firstName: string; lastName: string; dob: string; pcpName: string };
export type MatchResult = {
  patientId: string | null;
  docType: DocType;
  itemKey: string | null;
  confidence: number;
  reason: string;
  matchedBy: "ai" | "heuristic";
};

export function classify(text: string): DocType {
  const t = text.toLowerCase();
  if (/(denied|denial|not approved|adverse determination)/.test(t)) return "PRIOR_AUTH_DENIAL";
  if (/(authorization|auth(orization)? (number|#)|approved|certification)/.test(t) && /(approv|certif)/.test(t)) return "PRIOR_AUTH_APPROVAL";
  // Clearance first: clearance letters often say "H&P to follow".
  if (/(clearance|cleared for|medically (stable|optimized))/.test(t)) return "CLEARANCE";
  if (/(history (and|&) physical|h&p|h & p)/.test(t)) return "HP";
  return "OTHER";
}

function normDob(s: string) {
  const m = s.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (m) return `${m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`;
  return s;
}

function lev(a: string, b: string) {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return dp[a.length][b.length];
}

export function heuristicMatch(text: string, candidates: Candidate[]): MatchResult {
  const docType = classify(text);
  const lower = text.toLowerCase();
  const dobs = [...text.matchAll(/\b(\d{1,2}\/\d{1,2}\/\d{4}|\d{4}-\d{2}-\d{2})\b/g)].map((m) => normDob(m[1]));
  const words: string[] = lower.match(/[a-záéíóúñ'-]+/g) ?? [];

  let best = null as { c: Candidate; score: number; why: string[] } | null;
  for (const c of candidates) {
    let score = 0;
    const why: string[] = [];
    const ln = c.lastName.toLowerCase();
    const fn = c.firstName.toLowerCase();
    if (words.includes(ln)) { score += 0.45; why.push("last name"); }
    else if (words.some((w) => w.length > 3 && lev(w, ln) === 1)) { score += 0.15; why.push("last name (close spelling)"); }
    if (words.includes(fn)) { score += 0.2; why.push("first name"); }
    if (dobs.includes(c.dob)) { score += 0.45; why.push("date of birth"); }
    if (c.pcpName && lower.includes(c.pcpName.toLowerCase().replace(/^dr\.?\s*/, ""))) { score += 0.05; why.push("PCP"); }
    if (!best || score > best.score) best = { c, score, why };
  }
  if (!best || best.score < 0.5) {
    return { patientId: null, docType, itemKey: DOC_TYPE_ITEM[docType], confidence: best?.score ?? 0, reason: "No patient matched name + date of birth", matchedBy: "heuristic" };
  }
  return {
    patientId: best.c.id,
    docType,
    itemKey: DOC_TYPE_ITEM[docType],
    confidence: Math.min(0.99, best.score),
    reason: `Matched on ${best.why.join(", ")}`,
    matchedBy: "heuristic",
  };
}

export async function matchDocument(text: string, candidates: Candidate[]): Promise<MatchResult> {
  const heuristic = heuristicMatch(text, candidates);
  // Minimum necessary: the AI sees only name, DOB and PCP for candidates.
  const ai = await aiJSON<{ patientId: string | null; docType: DocType; confidence: number; reason: string }>({
    task: "match.document",
    system:
      'Match an inbound fax to one patient from the candidate list, and classify it. docType is one of CLEARANCE, HP, PRIOR_AUTH_APPROVAL, PRIOR_AUTH_DENIAL, OTHER. Require at least name + DOB agreement for confidence above 0.8. If no candidate fits, patientId is null. JSON keys: patientId, docType, confidence (0-1), reason (one short sentence, no PHI beyond initials).',
    prompt: `Candidates:\n${candidates.map((c) => `${c.id} | ${c.lastName}, ${c.firstName} | DOB ${c.dob} | PCP ${c.pcpName}`).join("\n")}\n\nFax text:\n${text}`,
    maxTokens: 1500,
  });
  if (!ai || !(ai.docType in DOC_TYPE_ITEM)) return heuristic;
  const valid = ai.patientId === null || candidates.some((c) => c.id === ai.patientId);
  if (!valid) return heuristic;
  return {
    patientId: ai.patientId,
    docType: ai.docType,
    itemKey: DOC_TYPE_ITEM[ai.docType],
    confidence: Math.max(0, Math.min(1, ai.confidence)),
    reason: ai.reason,
    matchedBy: "ai",
  };
}
