import type { ChecklistItem } from "@prisma/client";
import { RULES, ruleFor, type Severity } from "./rules";
import { daysBetween, today } from "./dates";

export type Flag = { itemKey: string; label: string; severity: Severity; tier: string; stalled: boolean };
export type Status = "green" | "blue" | "yellow" | "red";

export type Readiness = {
  daysToSurgery: number;
  done: number;
  total: number;
  pct: number;
  open: ChecklistItem[];
  flags: Flag[];
  stalled: ChecklistItem[];
  status: Status;
  fullyReady: boolean;
};

const SEV_RANK: Record<Severity, number> = { medium: 1, high: 2, critical: 3 };

function tierFor(days: number) {
  // flagTiers sorted tightest first: 2, 5, 10
  return [...RULES.flagTiers].sort((a, b) => a.daysBefore - b.daysBefore).find((t) => days <= t.daysBefore);
}

export function isStalled(i: ChecklistItem, now = new Date()) {
  if (i.status !== "IN_PROGRESS" || !i.startedAt) return false;
  return (now.getTime() - i.startedAt.getTime()) / 86_400_000 >= RULES.stalledAfterDays;
}

/**
 * Readiness for one eye/case. An open item is flagged once it's due
 * (days-to-surgery <= its dueDaysBefore), with severity by the 10/5/2-day tier.
 */
export function readiness(c: { surgeryDate: Date; checklist: ChecklistItem[] }): Readiness {
  const d = daysBetween(today(), c.surgeryDate);
  const items = c.checklist.filter((i) => i.status !== "NA");
  const done = items.filter((i) => i.status === "DONE").length;
  const open = items.filter((i) => i.status !== "DONE").sort((a, b) => a.sortOrder - b.sortOrder);
  const stalled = open.filter((i) => isStalled(i));
  const tier = tierFor(d);
  const flags: Flag[] = [];
  for (const i of open) {
    const due = ruleFor(i.key)?.dueDaysBefore ?? 10;
    const st = stalled.includes(i);
    if (tier && d <= due) {
      flags.push({ itemKey: i.key, label: i.label, severity: tier.severity, tier: tier.label, stalled: st });
    } else if (st) {
      flags.push({ itemKey: i.key, label: i.label, severity: "medium", tier: "stalled", stalled: true });
    }
  }
  flags.sort((a, b) => SEV_RANK[b.severity] - SEV_RANK[a.severity]);
  const worst = flags[0]?.severity;
  const fullyReady = open.length === 0;
  let status: Status = "blue";
  if (fullyReady) status = "green";
  else if (worst === "critical" || worst === "high" || stalled.length) status = "red";
  else if (worst === "medium") status = "yellow";
  return {
    daysToSurgery: d,
    done,
    total: items.length,
    pct: items.length ? Math.round((done / items.length) * 100) : 100,
    open,
    flags,
    stalled,
    status,
    fullyReady,
  };
}

export const STATUS_STYLE: Record<Status, { dot: string; chip: string; label: string }> = {
  green: { dot: "bg-emerald-500", chip: "bg-emerald-50 text-emerald-800 ring-emerald-200", label: "Ready" },
  blue: { dot: "bg-sky-400", chip: "bg-sky-50 text-sky-800 ring-sky-200", label: "On track" },
  yellow: { dot: "bg-amber-400", chip: "bg-amber-50 text-amber-900 ring-amber-200", label: "Needs attention" },
  red: { dot: "bg-rose-500", chip: "bg-rose-50 text-rose-800 ring-rose-200", label: "At risk" },
};

/** Plain-language reason for a huddle sheet / handoff line. */
export function reasonFor(itemKey: string, ctx: { lensName?: string; rideStatus?: string }) {
  switch (itemKey) {
    case "lens_in_inventory":
      return `${ctx.lensName ?? "lens"} not confirmed in stock`;
    case "ride_home":
      return ctx.rideStatus === "NONE" ? "patient says no ride available" : "no ride on file";
    case "pcp_clearance":
      return "PCP clearance not received";
    case "hp_on_file":
      return "no H&P on file";
    case "prior_auth":
      return "prior auth not approved";
    case "consent":
      return "consent not signed";
    case "arrival_reminder":
      return "arrival/fasting reminder not sent";
    case "drops_sent":
      return "drop instructions not sent";
    case "payment_collected":
      return "premium lens payment not collected";
    case "financial_waiver":
      return "financial waiver not signed";
    case "toric_marking":
      return "toric marking/axis plan not done";
    case "anticoag_instructions":
      return "anticoagulant instructions not given";
    default:
      return (ruleFor(itemKey)?.label ?? itemKey).toLowerCase() + " — not done";
  }
}
