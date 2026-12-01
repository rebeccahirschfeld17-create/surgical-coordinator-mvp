"use server";
/**
 * Server actions. Every state change records an ActivityLog entry with the
 * acting staff member — that IS the audit trail; staff never type log lines.
 */
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { db } from "./db";
import { actingAs } from "./staff";
import { isPatientScoped } from "./rules";
import { aiText } from "./ai";
import { aiPolish, generateDrafts } from "./drafts";
import { KIND_LABEL, type MessageKind } from "./templates";
import { DOC_TYPE_LABEL, matchDocument, type DocType } from "./matching";
import { fmtDay, today } from "./dates";
import { log } from "./log";

function refresh() {
  revalidatePath("/", "layout");
}

export async function setActingAs(name: string) {
  (await cookies()).set("actingAs", name, { path: "/" });
  refresh();
}

/** Set a checklist item's status. Patient-scoped items update both eyes. */
export async function setItemStatus(itemId: string, status: "OPEN" | "IN_PROGRESS" | "DONE", note?: string) {
  const who = await actingAs();
  const item = await db.checklistItem.findUniqueOrThrow({ where: { id: itemId }, include: { case: true } });
  await applyItemStatus(item.case.patientId, item.key, status, who, note, item.caseId);
  refresh();
}

async function applyItemStatus(patientId: string, key: string, status: "OPEN" | "IN_PROGRESS" | "DONE", who: string, note?: string, caseId?: string) {
  const scoped = isPatientScoped(key);
  const where = scoped || !caseId ? { key, case: { patientId }, status: { not: "NA" } } : { key, caseId, status: { not: "NA" } };
  const items = await db.checklistItem.findMany({ where });
  if (!items.length) return 0;
  const now = new Date();
  for (const it of items) {
    if (it.status === status && !note) continue;
    await db.checklistItem.update({
      where: { id: it.id },
      data: {
        status,
        note: note ?? it.note,
        completedAt: status === "DONE" ? now : null,
        completedBy: status === "DONE" ? who : null,
        startedAt: status === "IN_PROGRESS" ? it.startedAt ?? now : status === "OPEN" ? null : it.startedAt,
      },
    });
  }
  if (status === "DONE") await withdrawObsoleteDrafts(patientId, key, scoped ? undefined : items[0].caseId, who);
  const verb = status === "DONE" ? "Marked done" : status === "IN_PROGRESS" ? "Started" : "Re-opened";
  await db.activityLog.create({
    data: {
      patientId,
      caseId: scoped ? null : items[0].caseId,
      actor: who,
      action: `checklist.${status.toLowerCase()}`,
      detail: `${verb}: ${items[0].label}${scoped && items.length > 1 ? " (both eyes)" : ""}${note ? ` — ${note}` : ""}`,
    },
  });
  return items.length;
}

/** When an item is done, drafts chasing it are no longer needed. */
const OBSOLETES: Record<string, MessageKind[]> = {
  pcp_clearance: ["CLEARANCE_REQUEST", "FOLLOWUP_D3", "FOLLOWUP_D7"],
  prior_auth: ["PRIOR_AUTH"],
  drops_sent: ["DROP_INSTRUCTIONS"],
  arrival_reminder: ["PATIENT_REMINDER"],
};
async function withdrawObsoleteDrafts(patientId: string, key: string, caseId: string | undefined, who: string) {
  const kinds = OBSOLETES[key];
  if (!kinds) return;
  const stale = await db.message.findMany({ where: { patientId, status: "DRAFT", kind: { in: kinds }, ...(caseId ? { caseId } : {}) } });
  for (const m of stale) {
    await db.message.update({ where: { id: m.id }, data: { status: "DISCARDED" } });
    await db.activityLog.create({ data: { patientId, caseId: m.caseId, actor: "System", action: "message.withdrawn", detail: `Withdrew draft no longer needed: ${KIND_LABEL[m.kind as MessageKind]} (${who} marked item done)` } });
  }
}

export async function setRide(patientId: string, status: "CONFIRMED" | "UNKNOWN" | "NONE", name?: string) {
  const who = await actingAs();
  await db.patient.update({ where: { id: patientId }, data: { rideHomeStatus: status, rideHomeName: name || null } });
  await applyItemStatus(patientId, "ride_home", status === "CONFIRMED" ? "DONE" : "OPEN", who, status === "NONE" ? "Patient reports no ride" : undefined);
  refresh();
}

// ---------- Call notes ----------
export async function addCallNote(patientId: string, raw: string) {
  const who = await actingAs();
  if (!raw.trim()) return;
  const ai = await aiText({
    task: "callnote.summarize",
    system:
      "Summarize this staff call note into ONE line suitable for pasting into the EHR's patient communication log. Past tense, neutral, under 200 characters. Keep names of offices/people and any follow-up date. No clinical interpretation.",
    prompt: raw,
    maxTokens: 800,
  });
  const fallback = raw.replace(/\s+/g, " ").trim();
  const summary = ai ?? (fallback.length > 200 ? fallback.slice(0, 197) + "…" : fallback.charAt(0).toUpperCase() + fallback.slice(1));
  await db.callNote.create({ data: { patientId, author: who, raw, summary } });
  await db.activityLog.create({ data: { patientId, actor: who, action: "call.logged", detail: `Call note: ${summary}` } });
  refresh();
}

// ---------- Messages ----------
async function sendEffects(m: { id: string; kind: string; patientId: string; caseId: string | null; recipientName: string }, who: string) {
  const kind = m.kind as MessageKind;
  if (kind === "CLEARANCE_REQUEST") {
    const it = await db.checklistItem.findFirst({ where: { key: "pcp_clearance", case: { patientId: m.patientId } } });
    if (it && it.status === "OPEN") await applyItemStatus(m.patientId, "pcp_clearance", "IN_PROGRESS", who);
  }
  if (kind === "PRIOR_AUTH") {
    const it = await db.checklistItem.findFirst({ where: { key: "prior_auth", case: { patientId: m.patientId } } });
    if (it && it.status === "OPEN") await applyItemStatus(m.patientId, "prior_auth", "IN_PROGRESS", who);
  }
  if (kind === "DROP_INSTRUCTIONS" && m.caseId) await applyItemStatus(m.patientId, "drops_sent", "DONE", who, undefined, m.caseId);
  if (kind === "PATIENT_REMINDER" && m.caseId) await applyItemStatus(m.patientId, "arrival_reminder", "DONE", who, undefined, m.caseId);
}

/** Sending is simulated: we mark SENT and log it. */
async function sendOne(id: string, who: string, body?: string) {
  const m = await db.message.findUniqueOrThrow({ where: { id } });
  if (m.status !== "DRAFT") return false;
  await db.message.update({ where: { id }, data: { status: "SENT", approvedBy: who, sentAt: new Date(), ...(body !== undefined ? { body } : {}) } });
  await db.activityLog.create({
    data: {
      patientId: m.patientId,
      caseId: m.caseId,
      actor: who,
      action: "message.sent",
      detail: `Approved & sent (simulated) ${m.channel === "SMS" ? "text" : "fax"}: ${KIND_LABEL[m.kind as MessageKind]} → ${m.recipientName}${m.language === "es" ? " [ES]" : ""}`,
    },
  });
  await sendEffects(m, who);
  return true;
}

export async function approveMessage(id: string, body?: string) {
  const who = await actingAs();
  await sendOne(id, who, body);
  refresh();
}

export async function approveMany(ids: string[]) {
  const who = await actingAs();
  let n = 0;
  for (const id of ids) if (await sendOne(id, who)) n++;
  log.info("messages.batch_approved", { count: n });
  refresh();
  return n;
}

export async function saveMessage(id: string, body: string) {
  await db.message.update({ where: { id }, data: { body } });
  refresh();
}

export async function discardMessage(id: string) {
  const who = await actingAs();
  const m = await db.message.update({ where: { id }, data: { status: "DISCARDED" } });
  await db.activityLog.create({ data: { patientId: m.patientId, caseId: m.caseId, actor: who, action: "message.discarded", detail: `Discarded draft: ${KIND_LABEL[m.kind as MessageKind]}` } });
  refresh();
}

export async function polishWithAI(id: string): Promise<{ ok: boolean; reason?: string }> {
  const m = await db.message.findUniqueOrThrow({ where: { id } });
  const text = await aiPolish(m.kind as MessageKind, m.language, m.body, m.channel);
  if (!text) return { ok: false, reason: "AI unavailable (no API key set) — template draft kept." };
  await db.message.update({ where: { id }, data: { body: text, generatedBy: "ai" } });
  refresh();
  return { ok: true };
}

export async function refreshDrafts() {
  const who = await actingAs();
  const n = await generateDrafts(db, who);
  refresh();
  return n;
}

// ---------- Document inbox ----------
async function upcomingCaseFor(patientId: string) {
  return db.surgeryCase.findFirst({ where: { patientId, status: "SCHEDULED", surgeryDate: { gte: today() } }, orderBy: { surgeryDate: "asc" } });
}

export async function confirmDocument(docId: string, patientId: string, itemKey: string | null, docType?: string) {
  const who = await actingAs();
  const doc = await db.inboundDocument.findUniqueOrThrow({ where: { id: docId } });
  const type = (docType ?? doc.docType ?? "OTHER") as DocType;
  const src = `fax from ${doc.fromName}, received ${fmtDay(doc.receivedAt)}`;
  if (itemKey) {
    const c = await upcomingCaseFor(patientId);
    await applyItemStatus(patientId, itemKey, "DONE", who, `From ${src}`, c?.id);
  }
  if (type === "PRIOR_AUTH_DENIAL") {
    const it = await db.checklistItem.findFirst({ where: { key: "prior_auth", case: { patientId } } });
    if (it) await applyItemStatus(patientId, "prior_auth", "OPEN", who, `DENIED per ${src} — needs reconsideration/peer review`);
  }
  await db.inboundDocument.update({ where: { id: docId }, data: { status: "CONFIRMED", patientId, docType: type, suggestedItemKey: itemKey, resolvedBy: who, resolvedAt: new Date() } });
  await db.activityLog.create({
    data: { patientId, actor: who, action: "document.filed", detail: `Filed ${DOC_TYPE_LABEL[type]} (${src}). Attach to EHR chart.` },
  });
  refresh();
}

export async function dismissDocument(docId: string, reason: string) {
  const who = await actingAs();
  await db.inboundDocument.update({ where: { id: docId }, data: { status: "DISMISSED", resolvedBy: who, resolvedAt: new Date(), matchReason: reason || "Dismissed" } });
  refresh();
}

export async function sendToReview(docId: string) {
  await db.inboundDocument.update({ where: { id: docId }, data: { status: "NEEDS_REVIEW" } });
  refresh();
}

export async function rematchDocument(docId: string) {
  const doc = await db.inboundDocument.findUniqueOrThrow({ where: { id: docId } });
  const candidates = await db.patient.findMany({ select: { id: true, firstName: true, lastName: true, dob: true, pcpName: true } });
  const m = await matchDocument(doc.text, candidates);
  await db.inboundDocument.update({
    where: { id: docId },
    data: { docType: m.docType, suggestedPatientId: m.patientId, suggestedItemKey: m.itemKey, confidence: m.confidence, matchReason: m.reason, matchedBy: m.matchedBy, status: m.patientId ? "NEW" : "NEEDS_REVIEW" },
  });
  refresh();
  return m.matchedBy;
}

// ---------- Lenses ----------
export async function confirmLens(caseId: string) {
  const who = await actingAs();
  const c = await db.surgeryCase.findUniqueOrThrow({ where: { id: caseId } });
  await applyItemStatus(c.patientId, "lens_in_inventory", "DONE", who, `${c.lensModel} ${c.lensPower}${c.lensCyl ? " " + c.lensCyl : ""} pulled & labeled`, caseId);
  refresh();
}

export async function markOrdered(lines: { model: string; power: string; cyl: string | null; qty: number }[]) {
  const who = await actingAs();
  for (const l of lines) {
    const inv = await db.lensInventory.findFirst({ where: { model: l.model, power: l.power, cyl: l.cyl } });
    if (inv) await db.lensInventory.update({ where: { id: inv.id }, data: { qtyOnOrder: inv.qtyOnOrder + l.qty } });
    else {
      const lt = await db.lensType.findFirstOrThrow({ where: { key: l.cyl ? "toric" : l.model.includes("EDOF") ? "premium" : "monofocal" } });
      await db.lensInventory.create({ data: { lensTypeId: lt.id, model: l.model, power: l.power, cyl: l.cyl, qtyOnHand: 0, qtyOnOrder: l.qty } });
    }
  }
  await db.activityLog.create({ data: { actor: who, action: "lens.ordered", detail: `Lens order placed for ${lines.reduce((a, l) => a + l.qty, 0)} lens(es) (recorded; order placed with vendor outside app)` } });
  refresh();
}
