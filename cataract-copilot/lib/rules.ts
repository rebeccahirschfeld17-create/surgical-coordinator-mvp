import rules from "@/config/checklist-rules.json";
import type { Prisma, PrismaClient } from "@prisma/client";
import { ageOn } from "./dates";

export type RuleItem = {
  key: string;
  label: string;
  group: string;
  dueDaysBefore: number;
  scope?: "patient" | "case";
  when?: string;
};

export type Severity = "medium" | "high" | "critical";

export const RULES = rules as unknown as {
  flagTiers: { daysBefore: number; severity: Severity; label: string }[];
  stalledAfterDays: number;
  readyHoursBefore: number;
  hpMaxAgeDays: number;
  baseItems: RuleItem[];
  lensAddOns: Record<string, RuleItem[]>;
  surgeonExtras: Record<string, RuleItem[]>;
  payerExtras: Record<string, RuleItem[]>;
};

export type RuleContext = {
  surgeonKey: string;
  payerKey: string;
  payerRequiresPriorAuth: boolean;
  lensKey: string; // monofocal | toric | premium
  onAnticoagulant: boolean;
  dob: string;
  surgeryDate: Date;
};

function conditionHolds(when: string | undefined, ctx: RuleContext) {
  if (!when) return true;
  switch (when) {
    case "patient.onAnticoagulant":
      return ctx.onAnticoagulant;
    case "payer.requiresPriorAuth":
      return ctx.payerRequiresPriorAuth;
    case "patient.age70plus":
      return ageOn(ctx.dob, ctx.surgeryDate) >= 70;
    default:
      throw new Error(`Unknown rule condition: ${when}`);
  }
}

/** Pure function: which checklist items does this case need? */
export function buildChecklist(ctx: RuleContext): (RuleItem & { sortOrder: number })[] {
  const items = [
    ...RULES.baseItems,
    ...(RULES.lensAddOns[ctx.lensKey] ?? []),
    ...(RULES.surgeonExtras[ctx.surgeonKey] ?? []),
    ...(RULES.payerExtras[ctx.payerKey] ?? []),
  ].filter((i) => conditionHolds(i.when, ctx));
  return items.map((i, idx) => ({ ...i, sortOrder: idx }));
}

export function ruleFor(key: string): RuleItem | undefined {
  return [
    ...RULES.baseItems,
    ...Object.values(RULES.lensAddOns).flat(),
    ...Object.values(RULES.surgeonExtras).flat(),
    ...Object.values(RULES.payerExtras).flat(),
  ].find((i) => i.key === key);
}

export function isPatientScoped(key: string) {
  return ruleFor(key)?.scope === "patient";
}

type Tx = PrismaClient | Prisma.TransactionClient;

/**
 * Bring a case's stored checklist in line with the rules. Adds missing items,
 * marks items that no longer apply as NA (never deletes — keeps history), and
 * re-opens NA items that apply again. For patient-scoped items, copies status
 * from the patient's other eye so staff never mark the same thing twice.
 */
export async function syncChecklist(tx: Tx, caseId: string) {
  const c = await tx.surgeryCase.findUniqueOrThrow({
    where: { id: caseId },
    include: { lensType: true, checklist: true, patient: { include: { payer: true, surgeon: true } } },
  });
  const wanted = buildChecklist({
    surgeonKey: c.patient.surgeon.key,
    payerKey: c.patient.payer.key,
    payerRequiresPriorAuth: c.patient.payer.requiresPriorAuth,
    lensKey: c.lensType.key,
    onAnticoagulant: c.patient.onAnticoagulant,
    dob: c.patient.dob,
    surgeryDate: c.surgeryDate,
  });
  const wantedKeys = new Set(wanted.map((w) => w.key));

  const siblingItems = await tx.checklistItem.findMany({
    where: { case: { patientId: c.patientId, id: { not: c.id } } },
  });

  for (const w of wanted) {
    const existing = c.checklist.find((i) => i.key === w.key);
    if (!existing) {
      const sib = w.scope === "patient" ? siblingItems.find((s) => s.key === w.key && s.status !== "NA") : undefined;
      await tx.checklistItem.create({
        data: {
          caseId: c.id,
          key: w.key,
          label: w.label,
          group: w.group,
          sortOrder: w.sortOrder,
          status: sib?.status ?? "OPEN",
          completedAt: sib?.completedAt,
          completedBy: sib?.completedBy,
          startedAt: sib?.startedAt,
          note: sib?.note,
        },
      });
    } else if (existing.status === "NA") {
      await tx.checklistItem.update({ where: { id: existing.id }, data: { status: "OPEN", sortOrder: w.sortOrder } });
    } else {
      await tx.checklistItem.update({ where: { id: existing.id }, data: { sortOrder: w.sortOrder, label: w.label } });
    }
  }
  for (const i of c.checklist) {
    if (!wantedKeys.has(i.key) && i.status !== "NA") {
      await tx.checklistItem.update({ where: { id: i.id }, data: { status: "NA", note: "No longer required by rules" } });
    }
  }
}
