/**
 * Decides which outbound messages a case needs and drafts them.
 * Drafts land in the Approvals queue with status DRAFT; nothing is sent
 * until a staff member approves it.
 */
import type { Prisma, PrismaClient } from "@prisma/client";
import { renderTemplate, type DraftContext, type MessageKind, KIND_LABEL } from "./templates";
import { aiText } from "./ai";
import { daysBetween, today } from "./dates";

type Tx = PrismaClient | Prisma.TransactionClient;

const patientInclude = {
  surgeon: { include: { practice: true } },
  payer: true,
  cases: { include: { checklist: true, lensType: true }, orderBy: { surgeryDate: "asc" } },
  messages: true,
} as const;

type PatientFull = Prisma.PatientGetPayload<{ include: typeof patientInclude }>;

export function buildContext(p: PatientFull, staffName: string, daysSinceRequest?: number): DraftContext {
  const pr = p.surgeon.practice;
  const upcoming = p.cases.filter((c) => c.status === "SCHEDULED");
  return {
    practice: { name: pr.name, phone: pr.phone, fax: pr.fax, address: pr.address },
    staffName,
    patient: p,
    surgeon: p.surgeon,
    payer: p.payer,
    cases: (upcoming.length ? upcoming : p.cases).map((c) => ({
      eye: c.eye,
      surgeryDate: c.surgeryDate,
      arrivalTime: c.arrivalTime,
      lensName: c.lensType.name,
    })),
    daysSinceRequest,
  };
}

/** Which drafts does this patient need right now? */
export function neededDrafts(p: PatientFull): { kind: MessageKind; caseId: string; daysSinceRequest?: number }[] {
  const t = today();
  const out: { kind: MessageKind; caseId: string; daysSinceRequest?: number }[] = [];
  const has = (k: MessageKind, caseId?: string) =>
    p.messages.some((m) => m.kind === k && m.status !== "DISCARDED" && (!caseId || m.caseId === caseId));
  const upcoming = p.cases.filter((c) => c.status === "SCHEDULED" && c.surgeryDate >= t);
  if (!upcoming.length) return out;
  const first = upcoming[0];
  const item = (key: string, c = first) => c.checklist.find((i) => i.key === key && i.status !== "NA");
  const dFirst = daysBetween(t, first.surgeryDate);

  // Patient-level: clearance chase
  const clr = item("pcp_clearance");
  if (clr && clr.status === "OPEN" && dFirst <= 28 && !has("CLEARANCE_REQUEST")) {
    out.push({ kind: "CLEARANCE_REQUEST", caseId: first.id });
  }
  if (clr && clr.status === "IN_PROGRESS" && clr.startedAt) {
    const since = daysBetween(clr.startedAt, new Date());
    if (since >= 7 && !has("FOLLOWUP_D7")) out.push({ kind: "FOLLOWUP_D7", caseId: first.id, daysSinceRequest: since });
    else if (since >= 3 && since < 7 && !has("FOLLOWUP_D3")) out.push({ kind: "FOLLOWUP_D3", caseId: first.id, daysSinceRequest: since });
  }
  const pa = item("prior_auth");
  if (pa && pa.status === "OPEN" && !has("PRIOR_AUTH")) out.push({ kind: "PRIOR_AUTH", caseId: first.id });

  // Per-eye patient comms
  for (const c of upcoming) {
    const d = daysBetween(t, c.surgeryDate);
    const drops = item("drops_sent", c);
    if (drops && drops.status !== "DONE" && d <= 7 && !has("DROP_INSTRUCTIONS", c.id)) out.push({ kind: "DROP_INSTRUCTIONS", caseId: c.id });
    const rem = item("arrival_reminder", c);
    if (rem && rem.status !== "DONE" && d <= 3 && !has("PATIENT_REMINDER", c.id)) out.push({ kind: "PATIENT_REMINDER", caseId: c.id });
  }
  return out;
}

function recipientFor(kind: MessageKind, p: PatientFull) {
  if (kind === "PRIOR_AUTH") return { channel: "FAX", recipient: p.payer.priorAuthFax ?? "", recipientName: p.payer.name };
  if (kind === "DROP_INSTRUCTIONS" || kind === "PATIENT_REMINDER")
    return { channel: "SMS", recipient: p.phone, recipientName: `${p.firstName} ${p.lastName}` };
  return { channel: "FAX", recipient: p.pcpFax, recipientName: p.pcpName };
}

/** Scan every patient with upcoming surgery and create any missing drafts (template text). */
export async function generateDrafts(tx: Tx, staffName: string) {
  const patients = await tx.patient.findMany({ include: patientInclude });
  let created = 0;
  for (const p of patients) {
    for (const need of neededDrafts(p)) {
      const ctx = buildContext(p, staffName, need.daysSinceRequest);
      // Patient texts are per-eye: render for that eye only.
      if (need.kind === "DROP_INSTRUCTIONS" || need.kind === "PATIENT_REMINDER") {
        const c = p.cases.find((x) => x.id === need.caseId)!;
        ctx.cases = [{ eye: c.eye, surgeryDate: c.surgeryDate, arrivalTime: c.arrivalTime, lensName: c.lensType.name }];
      }
      const { subject, body } = renderTemplate(need.kind, ctx);
      await tx.message.create({
        data: {
          patientId: p.id,
          caseId: need.caseId,
          kind: need.kind,
          language: need.kind === "DROP_INSTRUCTIONS" || need.kind === "PATIENT_REMINDER" ? p.preferredLanguage : "en",
          subject,
          body,
          generatedBy: "template",
          ...recipientFor(need.kind, p),
        },
      });
      created++;
    }
  }
  return created;
}

/**
 * Ask the AI to polish a template draft. The template is passed in as the
 * source of truth so facts (dates, numbers, protocol text) can't drift.
 */
export async function aiPolish(kind: MessageKind, language: string, templateBody: string, channel: string) {
  return aiText({
    task: `draft.${kind}`,
    system:
      "Rewrite the draft so it reads naturally and professionally. Keep every fact, date, time, phone/fax number, and any quoted protocol text exactly as given. " +
      (channel === "SMS"
        ? "It's an SMS to a patient: plain words, 6th-grade reading level, under 480 characters, no medical advice beyond the quoted protocol."
        : "It's a fax: concise and courteous; keep the header lines (To/Fax/Re) and any checkbox lists.") +
      (language === "es" ? " Write in clear, warm Latin American Spanish." : " Write in English.") +
      " Return only the message body.",
    prompt: `Message type: ${KIND_LABEL[kind]}\n\nDraft:\n${templateBody}`,
    maxTokens: 2000,
  });
}
