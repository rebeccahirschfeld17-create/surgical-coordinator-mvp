/**
 * End-of-day handoff. The facts are computed deterministically; the AI (if
 * on) only rewrites them into a tighter note and is told not to add facts.
 */
import { db } from "./db";
import { loadUpcomingCases } from "./queries";
import { huddle, nextSurgeryDay, openItems } from "./worklist";
import { aiText } from "./ai";
import { fmtDay, addDays, today } from "./dates";
import { initials } from "./phi";

const plural = (n: number, s: string, p = s + "s") => `${n} ${n === 1 ? s : p}`;

export async function handoffFacts() {
  const rows = await loadUpcomingCases();
  const items = openItems(rows);
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const [drafts, faxes, todayLog] = await Promise.all([
    db.message.count({ where: { status: "DRAFT" } }),
    db.inboundDocument.count({ where: { status: { in: ["NEW", "NEEDS_REVIEW"] } } }),
    db.activityLog.findMany({ where: { createdAt: { gte: start }, actor: { not: "System" } } }),
  ]);
  const who = (w: { patientName: string }) => {
    const [last, first] = w.patientName.split(", ");
    return initials({ firstName: first, lastName: last });
  };
  const clearances = items.filter((i) => i.itemKey === "pcp_clearance" && i.daysToSurgery <= 14);
  const hps = items.filter((i) => i.itemKey === "hp_on_file" && i.daysToSurgery <= 10);
  const auths = items.filter((i) => i.itemKey === "prior_auth");
  const denied = rows.filter((r) => r.checklist.some((c) => c.key === "prior_auth" && c.note?.includes("DENIED") && c.status !== "DONE"));
  const lensProblems = rows.filter((r) => r.r.daysToSurgery <= 14 && r.alloc !== "in_stock");
  const stalled = items.filter((i) => i.stalled);
  const day = nextSurgeryDay(rows);
  const next = day === null ? [] : huddle(rows.filter((r) => r.r.daysToSurgery === day));
  return {
    clearances: clearances.map((w) => `${who(w)} (${fmtDay(w.surgeryDate)}${w.stalled ? ", stalled" : ""})`),
    hps: hps.map((w) => `${who(w)} (${fmtDay(w.surgeryDate)})`),
    auths: auths.map((w) => `${who(w)} (${w.status === "IN_PROGRESS" ? "submitted" : "not submitted"})`),
    denied: [...new Set(denied.map((r) => initials(r.patient)))],
    lenses: lensProblems.map((r) => `${initials(r.patient)} ${r.eye} ${r.lensModel} ${r.lensPower}${r.lensCyl ? " " + r.lensCyl : ""} — ${r.alloc.replace("_", " ")}`),
    stalled: stalled.map((w) => `${who(w)}: ${w.label}`),
    drafts,
    faxes,
    nextDay: day === null ? null : fmtDay(addDays(today(), day)),
    nextCounts: { total: next.length, green: next.filter((n) => n.color === "green").length, yellow: next.filter((n) => n.color === "yellow").length, red: next.filter((n) => n.color === "red").length },
    nextIssues: next.filter((n) => n.color !== "green").map((n) => `${initials(n.row.patient)} ${n.row.eye} (${n.color}): ${n.reasons.join("; ")}`),
    doneToday: {
      items: todayLog.filter((a) => a.action === "checklist.done").length,
      sent: todayLog.filter((a) => a.action === "message.sent").length,
      filed: todayLog.filter((a) => a.action === "document.filed").length,
      calls: todayLog.filter((a) => a.action === "call.logged").length,
    },
  };
}

export function renderHandoff(f: Awaited<ReturnType<typeof handoffFacts>>, who: string) {
  const L: string[] = [];
  const date = new Date().toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
  L.push(`END-OF-DAY HANDOFF — ${date} — from ${who}`);
  L.push("");
  L.push(
    `Headline: ${plural(f.clearances.length, "clearance")} still out, ${plural(f.auths.length, "prior auth")} pending, ${plural(f.lenses.length, "lens issue")}, ${plural(f.drafts, "draft")} awaiting approval, ${plural(f.faxes, "fax", "faxes")} unfiled.`,
  );
  if (f.nextDay) {
    L.push("");
    L.push(`NEXT SURGERY DAY (${f.nextDay}): ${f.nextCounts.total} cases — ${f.nextCounts.green} green, ${f.nextCounts.yellow} yellow, ${f.nextCounts.red} red`);
    f.nextIssues.forEach((x) => L.push(`  • ${x}`));
  }
  const sec = (title: string, xs: string[]) => {
    if (!xs.length) return;
    L.push("");
    L.push(`${title} (${xs.length})`);
    xs.forEach((x) => L.push(`  • ${x}`));
  };
  sec("STALLED — needs a phone call", f.stalled);
  sec("PRIOR AUTH DENIED — needs reconsideration", f.denied);
  sec("Clearances still out (surgery ≤14 days)", f.clearances);
  sec("H&Ps missing (surgery ≤10 days)", f.hps);
  sec("Prior auths pending", f.auths);
  sec("Lenses not on shelf (≤14 days)", f.lenses);
  L.push("");
  L.push(`Done today: ${plural(f.doneToday.items, "checklist item")} completed, ${plural(f.doneToday.sent, "message")} sent, ${plural(f.doneToday.filed, "fax", "faxes")} filed, ${plural(f.doneToday.calls, "call")} logged.`);
  return L.join("\n");
}

export async function buildHandoff(who: string, useAI: boolean) {
  const facts = await handoffFacts();
  const text = renderHandoff(facts, who);
  if (!useAI) return { text, mode: "template" as const };
  const ai = await aiText({
    task: "handoff.summary",
    system:
      "Rewrite this end-of-day handoff for the next coordinator. Keep it scannable plain text (no markdown headers), lead with what must happen first thing tomorrow, keep patient initials exactly as given, and do NOT add, drop, or change any fact or number.",
    prompt: text,
    maxTokens: 3000,
  });
  return ai ? { text: ai, mode: "ai" as const } : { text, mode: "template" as const };
}
