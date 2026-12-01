import { db } from "./db";
import { readiness, type Readiness } from "./readiness";
import { allocate, type Allocation } from "./inventory";
import { today } from "./dates";
import type { Prisma } from "@prisma/client";

export const caseInclude = {
  checklist: { orderBy: { sortOrder: "asc" } },
  lensType: true,
  patient: { include: { payer: true, surgeon: true } },
} as const;

export type CaseFull = Prisma.SurgeryCaseGetPayload<{ include: typeof caseInclude }>;
export type CaseRow = CaseFull & { r: Readiness; alloc: Allocation };

/** All upcoming scheduled cases with readiness + lens allocation computed. */
export async function loadUpcomingCases(): Promise<CaseRow[]> {
  const [cases, inventory] = await Promise.all([
    db.surgeryCase.findMany({
      where: { status: "SCHEDULED", surgeryDate: { gte: today() } },
      include: caseInclude,
      orderBy: [{ surgeryDate: "asc" }, { arrivalTime: "asc" }],
    }),
    db.lensInventory.findMany(),
  ]);
  const alloc = allocate(
    cases.map((c) => ({ caseId: c.id, surgeryDate: c.surgeryDate, lensModel: c.lensModel, lensPower: c.lensPower, lensCyl: c.lensCyl })),
    inventory,
  );
  return cases.map((c) => ({ ...c, r: readiness(c), alloc: alloc.get(c.id) ?? "not_stocked" }));
}

/** Headline metric: of cases within the next 48h, how many are fully ready. */
export function readyMetric(rows: CaseRow[]) {
  const within = rows.filter((c) => c.r.daysToSurgery <= 2);
  const ready = within.filter((c) => c.r.fullyReady).length;
  const week = rows.filter((c) => c.r.daysToSurgery <= 7);
  return {
    within48: within.length,
    ready48: ready,
    pct48: within.length ? Math.round((ready / within.length) * 100) : 100,
    week: week.length,
    weekReady: week.filter((c) => c.r.fullyReady).length,
  };
}
