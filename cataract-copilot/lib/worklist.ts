/**
 * Derived worklists shared by Today, Huddle and Handoff. Pure functions over
 * already-loaded data, so they're cheap and consistent across screens.
 */
import type { CaseRow } from "./queries";
import { isStalled, reasonFor } from "./readiness";
import { isPatientScoped } from "./rules";
import { daysBetween } from "./dates";

export type WorkItem = {
  patientId: string;
  patientName: string;
  lang: string;
  itemKey: string;
  itemId: string;
  label: string;
  status: string;
  daysToSurgery: number;
  surgeryDate: Date;
  eye: string;
  stalled: boolean;
  since: number | null; // days since chasing started
  severity: "medium" | "high" | "critical" | null;
  note: string | null;
};

/** Open items across all cases, de-duplicated for patient-scoped items (earliest eye wins). */
export function openItems(rows: CaseRow[]): WorkItem[] {
  const seen = new Set<string>();
  const out: WorkItem[] = [];
  for (const c of rows) {
    for (const i of c.r.open) {
      const k = isPatientScoped(i.key) ? `${c.patientId}|${i.key}` : `${c.id}|${i.key}`;
      if (seen.has(k)) continue;
      seen.add(k);
      const flag = c.r.flags.find((f) => f.itemKey === i.key);
      out.push({
        patientId: c.patientId,
        patientName: `${c.patient.lastName}, ${c.patient.firstName}`,
        lang: c.patient.preferredLanguage,
        itemKey: i.key,
        itemId: i.id,
        label: i.label,
        status: i.status,
        daysToSurgery: c.r.daysToSurgery,
        surgeryDate: c.surgeryDate,
        eye: c.eye,
        stalled: isStalled(i),
        since: i.startedAt ? daysBetween(i.startedAt, new Date()) : null,
        severity: flag?.severity ?? null,
        note: i.note,
      });
    }
  }
  return out.sort((a, b) => a.daysToSurgery - b.daysToSurgery);
}

// ---------- Huddle classification ----------
/** Items that, if missing the night before, mean the case cannot safely proceed as planned. */
const BLOCKING = new Set([
  "pcp_clearance", "hp_on_file", "prior_auth", "lens_in_inventory", "consent", "biometry",
  "toric_marking", "financial_waiver", "payment_collected", "anticoag_instructions", "premium_counseling",
  "okafor_oct", "ramos_ekg",
]);

export type HuddleLine = { row: CaseRow; color: "green" | "yellow" | "red"; reasons: string[] };

export function huddle(rows: CaseRow[]): HuddleLine[] {
  return rows.map((row) => {
    const reasons: string[] = [];
    let red = false;
    for (const i of row.r.open) {
      const isRideNone = i.key === "ride_home" && row.patient.rideHomeStatus === "NONE";
      if (BLOCKING.has(i.key) || isRideNone) red = true;
      reasons.push(reasonFor(i.key, { lensName: lensPhrase(row), rideStatus: row.patient.rideHomeStatus }));
    }
    if (row.alloc !== "in_stock" && row.r.open.some((i) => i.key === "lens_in_inventory")) {
      red = true;
    }
    const color = reasons.length === 0 ? "green" : red ? "red" : "yellow";
    return { row, color, reasons };
  });
}

function lensPhrase(row: CaseRow) {
  const kind = row.lensType.key === "toric" ? "toric lens" : row.lensType.key === "premium" ? "premium lens" : "lens";
  const where = { in_stock: "", on_order: " (on order)", backordered: " (back-ordered)", not_stocked: " (none on shelf)" }[row.alloc];
  return `${kind} ${row.lensPower}${row.lensCyl ? " " + row.lensCyl : ""}${where}`;
}

/** Next surgery day on or after tomorrow (so Friday's huddle shows Monday). */
export function nextSurgeryDay(rows: CaseRow[]) {
  const future = rows.filter((r) => r.r.daysToSurgery >= 1).map((r) => r.r.daysToSurgery);
  return future.length ? Math.min(...future) : null;
}
