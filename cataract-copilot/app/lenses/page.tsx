import Link from "next/link";
import { loadUpcomingCases } from "@/lib/queries";
import { db } from "@/lib/db";
import { orderList, specLabel, ALLOC_LABEL } from "@/lib/inventory";
import { daysUntil, fmtDay, relDays } from "@/lib/dates";
import { confirmLens, markOrdered } from "@/lib/actions";
import { Badge, Card, CardHeader, Empty, PageHeader } from "@/components/ui";
import { ActionButton, CopyButton } from "@/components/client";

const TONE = { in_stock: "emerald", on_order: "amber", backordered: "rose", not_stocked: "rose" } as const;

export default async function Lenses({ searchParams }: { searchParams: Promise<{ days?: string }> }) {
  const days = (await searchParams).days === "7" ? 7 : 14;
  const [rows, inventory, practice] = await Promise.all([loadUpcomingCases(), db.lensInventory.findMany(), db.practice.findFirst()]);
  const window = rows.filter((r) => r.r.daysToSurgery <= days);
  const lines = orderList(
    window.map((r) => ({ caseId: r.id, surgeryDate: r.surgeryDate, lensModel: r.lensModel, lensPower: r.lensPower, lensCyl: r.lensCyl })),
    inventory,
  );
  const toOrder = lines.filter((l) => l.toOrder > 0 || l.backordered);
  const byId = new Map(window.map((r) => [r.id, r]));
  const orderText = [
    `LENS ORDER — ${practice?.name} — ${new Date().toLocaleDateString("en-US")}`,
    `Covers surgeries in the next ${days} days. DRAFT — verify before submitting to vendor.`,
    "",
    ...toOrder.filter((l) => l.toOrder > 0).map((l) => `${l.toOrder} x ${specLabel(l.model, l.power, l.cyl)}   (first needed ${fmtDay(l.firstNeeded)})`),
    ...toOrder.filter((l) => l.backordered).map((l) => `NOTE: ${specLabel(l.model, l.power, l.cyl)} is BACK-ORDERED — ask vendor for ETA / alternative source`),
  ].join("\n");
  const unconfirmed = window.filter((r) => r.r.open.some((i) => i.key === "lens_in_inventory"));

  return (
    <>
      <PageHeader
        title="Lens order list"
        subtitle={`Surgeries in the next ${days} days vs. shelf inventory. Lens selections and powers come from the surgeon's plan in the EHR — this list only checks stock.`}
        actions={
          <>
            <Link href="/lenses?days=7" className={days === 7 ? "btn-primary" : "btn-secondary"}>
              7 days
            </Link>
            <Link href="/lenses?days=14" className={days === 14 ? "btn-primary" : "btn-secondary"}>
              14 days
            </Link>
          </>
        }
      />

      <Card className="mb-5">
        <CardHeader
          title="Draft order"
          count={toOrder.length}
          tone={toOrder.length ? "amber" : "slate"}
          right={
            toOrder.some((l) => l.toOrder > 0) && (
              <div className="flex gap-2">
                <CopyButton text={orderText} label="Copy order" className="!min-h-[36px]" />
                <ActionButton
                  action={markOrdered.bind(null, toOrder.filter((l) => l.toOrder > 0).map((l) => ({ model: l.model, power: l.power, cyl: l.cyl, qty: l.toOrder })))}
                  variant="primary"
                  className="!min-h-[36px]"
                  confirm="Record these lenses as ordered? (Place the actual order with your vendor.)"
                >
                  Mark as ordered
                </ActionButton>
              </div>
            )
          }
        />
        {toOrder.length ? (
          <table className="w-full text-[15px]">
            <thead className="border-b border-slate-100 bg-slate-50">
              <tr>
                <th className="th">Lens</th>
                <th className="th text-right">Needed</th>
                <th className="th text-right">On hand</th>
                <th className="th text-right">On order</th>
                <th className="th text-right">To order</th>
                <th className="th">First needed</th>
                <th className="th">For</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {toOrder.map((l) => (
                <tr key={l.key}>
                  <td className="td font-mono text-sm">
                    {specLabel(l.model, l.power, l.cyl)} {l.backordered && <Badge tone="rose">Back-ordered</Badge>}
                  </td>
                  <td className="td text-right tabular-nums">{l.needed}</td>
                  <td className="td text-right tabular-nums">{l.onHand}</td>
                  <td className="td text-right tabular-nums">{l.onOrder}</td>
                  <td className="td text-right text-lg font-semibold tabular-nums text-rose-700">{l.toOrder || "—"}</td>
                  <td className="td whitespace-nowrap text-sm">
                    {fmtDay(l.firstNeeded)} <span className="text-slate-500">({relDays(daysUntil(l.firstNeeded))})</span>
                  </td>
                  <td className="td text-sm">
                    {l.caseIds.map((id) => {
                      const r = byId.get(id)!;
                      return (
                        <Link key={id} href={`/cases/${r.patientId}`} className="mr-2 hover:text-teal-700">
                          {r.patient.lastName} {r.eye}
                        </Link>
                      );
                    })}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <Empty>Everything needed in the next {days} days is on the shelf or on order.</Empty>
        )}
      </Card>

      <Card>
        <CardHeader title="Lens not yet confirmed for case" count={unconfirmed.length} />
        {unconfirmed.length ? (
          <ul className="divide-y divide-slate-100">
            {unconfirmed.map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-3 px-5 py-3">
                <div>
                  <Link href={`/cases/${r.patientId}`} className="font-medium hover:text-teal-700">
                    {r.patient.lastName}, {r.patient.firstName}
                  </Link>
                  <span className="ml-2 text-sm text-slate-500">
                    {r.eye} · {fmtDay(r.surgeryDate)} · <span className="font-mono">{specLabel(r.lensModel, r.lensPower, r.lensCyl)}</span>
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <Badge tone={TONE[r.alloc]}>{ALLOC_LABEL[r.alloc]}</Badge>
                  {r.alloc === "in_stock" && (
                    <ActionButton action={confirmLens.bind(null, r.id)} variant="secondary" className="!min-h-[36px]">
                      Confirm pulled
                    </ActionButton>
                  )}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <Empty>All lenses confirmed for this window.</Empty>
        )}
      </Card>
    </>
  );
}
