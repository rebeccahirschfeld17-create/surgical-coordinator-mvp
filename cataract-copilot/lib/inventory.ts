/**
 * Lens inventory vs. upcoming cases. The app never chooses a lens or power —
 * it only checks whether the lens the surgeon already selected is on the shelf.
 */
import type { LensInventory } from "@prisma/client";

export type LensNeed = {
  caseId: string;
  surgeryDate: Date;
  lensModel: string;
  lensPower: string;
  lensCyl: string | null;
};

export type Allocation = "in_stock" | "on_order" | "backordered" | "not_stocked";

export function specKey(model: string, power: string, cyl: string | null) {
  return `${model}|${power}|${cyl ?? ""}`;
}

export function specLabel(model: string, power: string, cyl: string | null) {
  return `${model} ${power} D${cyl ? ` ${cyl}` : ""}`;
}

/** Allocate stock to cases in surgery-date order (earliest first). */
export function allocate(needs: LensNeed[], inventory: LensInventory[]) {
  const stock = new Map(inventory.map((i) => [specKey(i.model, i.power, i.cyl), { ...i, left: i.qtyOnHand, orderLeft: i.qtyOnOrder }]));
  const byCase = new Map<string, Allocation>();
  const sorted = [...needs].sort((a, b) => a.surgeryDate.getTime() - b.surgeryDate.getTime());
  for (const n of sorted) {
    const s = stock.get(specKey(n.lensModel, n.lensPower, n.lensCyl));
    if (!s) byCase.set(n.caseId, "not_stocked");
    else if (s.left > 0) { s.left--; byCase.set(n.caseId, "in_stock"); }
    else if (s.backordered) byCase.set(n.caseId, "backordered");
    else if (s.orderLeft > 0) { s.orderLeft--; byCase.set(n.caseId, "on_order"); }
    else byCase.set(n.caseId, "not_stocked");
  }
  return byCase;
}

export type OrderLine = {
  key: string;
  model: string;
  power: string;
  cyl: string | null;
  needed: number;
  onHand: number;
  onOrder: number;
  backordered: boolean;
  toOrder: number;
  firstNeeded: Date;
  caseIds: string[];
};

export function orderList(needs: LensNeed[], inventory: LensInventory[]): OrderLine[] {
  const inv = new Map(inventory.map((i) => [specKey(i.model, i.power, i.cyl), i]));
  const lines = new Map<string, OrderLine>();
  for (const n of needs) {
    const k = specKey(n.lensModel, n.lensPower, n.lensCyl);
    const i = inv.get(k);
    const l =
      lines.get(k) ??
      ({ key: k, model: n.lensModel, power: n.lensPower, cyl: n.lensCyl, needed: 0, onHand: i?.qtyOnHand ?? 0, onOrder: i?.qtyOnOrder ?? 0, backordered: i?.backordered ?? false, toOrder: 0, firstNeeded: n.surgeryDate, caseIds: [] } as OrderLine);
    l.needed++;
    l.caseIds.push(n.caseId);
    if (n.surgeryDate < l.firstNeeded) l.firstNeeded = n.surgeryDate;
    lines.set(k, l);
  }
  for (const l of lines.values()) l.toOrder = Math.max(0, l.needed - l.onHand - l.onOrder);
  return [...lines.values()].sort((a, b) => b.toOrder - a.toOrder || a.firstNeeded.getTime() - b.firstNeeded.getTime());
}

export const ALLOC_LABEL: Record<Allocation, string> = {
  in_stock: "In stock",
  on_order: "On order",
  backordered: "Back-ordered",
  not_stocked: "Not in stock",
};
