/**
 * Protocol Q&A grounded ONLY in the practice's own documents (protocols/*.md).
 * Answers always carry citations to document + section. If the documents
 * don't cover the question, we say so rather than guessing.
 */
import fs from "node:fs";
import path from "node:path";
import { aiText } from "./ai";

export type Section = { id: string; doc: string; docTitle: string; heading: string; text: string };
export type Answer = { answer: string; citations: Section[]; found: boolean; mode: "ai" | "search" };

const DIR = path.join(process.cwd(), "protocols");

export function loadSections(): Section[] {
  const out: Section[] = [];
  for (const file of fs.readdirSync(DIR).filter((f) => f.endsWith(".md")).sort()) {
    const raw = fs.readFileSync(path.join(DIR, file), "utf8");
    const docTitle = raw.match(/^# (.+)$/m)?.[1] ?? file;
    const parts = raw.split(/^## /m).slice(1);
    parts.forEach((p, i) => {
      const [heading, ...rest] = p.split("\n");
      out.push({ id: `${file.replace(".md", "")}#${i + 1}`, doc: file, docTitle, heading: heading.trim(), text: rest.join("\n").trim() });
    });
  }
  return out;
}

const STOP = new Set("a an the of for to in on and or is are be do does what whats what's which who how when before after need needs needed with by at it this that my our dr doctor case cases patient patients i we you can should".split(" "));
const SYN: Record<string, string[]> = {
  toric: ["toric", "astigmatism", "axis", "marking"],
  premium: ["premium", "multifocal", "edof"],
  drops: ["drops", "drop"],
  auth: ["auth", "authorization", "prior"],
  ride: ["ride", "driver"],
  blood: ["anticoagulant", "anticoagulants", "thinner"],
  eat: ["fasting", "eat", "drink"],
  pay: ["payment", "price", "pricing", "cost", "waiver"],
};

function terms(q: string) {
  const words = q.toLowerCase().replace(/[^a-z0-9&\s-]/g, " ").split(/\s+/).filter((w) => w.length >= 3 && !STOP.has(w));
  const set = new Set<string>();
  for (const w of words) {
    const stem = w.length > 5 ? w.replace(/(ing|es|s)$/, "") : w;
    set.add(w);
    set.add(stem);
    for (const group of Object.values(SYN)) if (group.some((g) => g.startsWith(stem) || stem.startsWith(g))) group.forEach((g) => set.add(g));
  }
  return [...set].filter((t) => t.length > 1);
}

const SURGEONS = ["okafor", "lindqvist", "ramos"];
const PAYERS: Record<string, string> = { humana: "Humana", aetna: "Aetna", medicare: "Medicare", blue: "Blue Cross", bcbs: "Blue Cross" };

export function search(question: string, k = 4): { section: Section; score: number }[] {
  const sections = loadSections();
  const q = question.toLowerCase();
  const surgeon = SURGEONS.find((s) => q.includes(s));
  const payer = Object.keys(PAYERS).find((p) => q.includes(p));
  const ts = terms(question).filter((t) => !SURGEONS.includes(t));
  const scored = sections.map((s) => {
    const hay = `${s.heading} ${s.text}`.toLowerCase();
    const head = s.heading.toLowerCase();
    let score = 0;
    for (const t of ts) {
      if (head.includes(t)) score += 3;
      if (hay.includes(t)) score += 1;
    }
    // If a surgeon is named, prefer their document; other surgeons' docs are excluded.
    const docSurgeon = SURGEONS.find((n) => s.doc.includes(n));
    if (surgeon && docSurgeon && docSurgeon !== surgeon) score = 0;
    if (surgeon && docSurgeon === surgeon) score *= 1.6;
    if (!surgeon && docSurgeon) score *= 0.6; // practice-wide policy wins unless a surgeon is named
    if (payer && s.heading.includes(PAYERS[payer])) score += 6;
    return { section: s, score };
  });
  return scored.filter((x) => x.score >= 3).sort((a, b) => b.score - a.score).slice(0, k);
}

export async function answer(question: string): Promise<Answer> {
  const hits = search(question, 6);
  if (!hits.length) {
    return { answer: "I couldn't find this in the practice's protocol documents. Please check with the surgeon's team or the practice manager.", citations: [], found: false, mode: "search" };
  }
  const ctx = hits.map((h, i) => `[S${i + 1}] ${h.section.docTitle} — ${h.section.heading}\n${h.section.text}`).join("\n\n");
  const ai = await aiText({
    task: "protocol.qa",
    system:
      "Answer the staff member's question using ONLY the numbered excerpts from the practice's documents. Cite every statement with its excerpt number like [S2]. Be brief: a short sentence or a few bullets. If the excerpts don't answer the question, reply with exactly: NOT_FOUND. Do not add medical advice or anything not in the excerpts.",
    prompt: `Excerpts:\n${ctx}\n\nQuestion: ${question}`,
    maxTokens: 2000,
  });
  if (ai) {
    if (ai.trim() === "NOT_FOUND") {
      return { answer: "The practice's documents don't answer this. Please check with the surgeon's team or the practice manager.", citations: [], found: false, mode: "ai" };
    }
    const used = [...new Set([...ai.matchAll(/\[S(\d+)\]/g)].map((m) => Number(m[1]) - 1))].filter((i) => hits[i]);
    // Renumber citations to match the list we return.
    let text = ai;
    used.forEach((orig, newIdx) => {
      text = text.replaceAll(`[S${orig + 1}]`, `[§${newIdx + 1}]`);
    });
    return { answer: text.replaceAll("[§", "["), citations: used.map((i) => hits[i].section), found: true, mode: "ai" };
  }
  // Offline fallback: quote the best-matching sections verbatim.
  const top = hits.filter((h) => h.score >= hits[0].score * 0.7).slice(0, 3);
  return {
    answer: top.map((h, i) => `From “${h.section.heading}” [${i + 1}]:\n${h.section.text}`).join("\n\n"),
    citations: top.map((h) => h.section),
    found: true,
    mode: "search",
  };
}
