import Link from "next/link";
import { db } from "@/lib/db";
import { loadUpcomingCases, readyMetric } from "@/lib/queries";
import { openItems, type WorkItem } from "@/lib/worklist";
import { actingAs } from "@/lib/staff";
import { fmtDay, relDays } from "@/lib/dates";
import { setItemStatus, confirmLens } from "@/lib/actions";
import { KIND_LABEL, type MessageKind } from "@/lib/templates";
import { ALLOC_LABEL } from "@/lib/inventory";
import { Badge, Card, CardHeader, Empty, LangBadge, PageHeader, PatientLink } from "@/components/ui";
import { ActionButton } from "@/components/client";

function Row({ w, children }: { w: WorkItem; children?: React.ReactNode }) {
  return (
    <li className="flex items-center justify-between gap-4 px-5 py-3">
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <PatientLink id={w.patientId}>{w.patientName}</PatientLink>
          <LangBadge lang={w.lang} />
        </div>
        <div className="text-sm text-slate-500">
          {w.label} · surgery {fmtDay(w.surgeryDate)} ({relDays(w.daysToSurgery)})
          {w.since !== null && w.status === "IN_PROGRESS" && <span className={w.stalled ? "font-semibold text-rose-700" : ""}> · requested {w.since}d ago</span>}
        </div>
      </div>
      <div className="flex shrink-0 gap-2">{children}</div>
    </li>
  );
}

export default async function Today() {
  const [rows, me, drafts, inbox] = await Promise.all([
    loadUpcomingCases(),
    actingAs(),
    db.message.groupBy({ by: ["kind"], where: { status: "DRAFT" }, _count: true }),
    db.inboundDocument.findMany({ where: { status: { in: ["NEW", "NEEDS_REVIEW"] } } }),
  ]);
  const items = openItems(rows);
  const m = readyMetric(rows);
  const stalled = items.filter((i) => i.stalled);
  const clearances = items.filter((i) => ["pcp_clearance", "hp_on_file"].includes(i.itemKey) && !i.stalled && i.daysToSurgery <= 21);
  const auths = items.filter((i) => i.itemKey === "prior_auth" && !i.stalled);
  const lensRows = rows.filter((r) => r.r.daysToSurgery <= 14 && r.r.open.some((i) => i.key === "lens_in_inventory"));
  const toConfirm = lensRows.filter((r) => r.alloc === "in_stock");
  const toOrder = lensRows.filter((r) => r.alloc !== "in_stock");
  const dueSoon = items.filter((i) => i.severity && !["pcp_clearance", "hp_on_file", "prior_auth", "lens_in_inventory"].includes(i.itemKey) && !i.stalled);
  const draftTotal = drafts.reduce((a, d) => a + d._count, 0);
  const firstName = me.split(" ")[0];
  const hour = new Date().getHours();

  return (
    <>
      <PageHeader
        title={`Good ${hour < 12 ? "morning" : hour < 17 ? "afternoon" : "evening"}, ${firstName}`}
        subtitle={`${new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })} — here's what needs you today.`}
      />

      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Card className="p-5">
          <div className="text-sm font-medium text-slate-500">Fully ready 48h before surgery</div>
          <div className={`mt-1 text-3xl font-semibold tabular-nums ${m.pct48 >= 90 ? "text-emerald-700" : m.pct48 >= 70 ? "text-amber-700" : "text-rose-700"}`}>{m.pct48}%</div>
          <div className="text-sm text-slate-500">
            {m.ready48} of {m.within48} cases
          </div>
        </Card>
        <Card className="p-5">
          <div className="text-sm font-medium text-slate-500">Cases next 7 days</div>
          <div className="mt-1 text-3xl font-semibold tabular-nums">{m.week}</div>
          <div className="text-sm text-slate-500">{m.weekReady} fully ready</div>
        </Card>
        <Link href="/approvals">
          <Card className="h-full p-5 hover:border-teal-400">
            <div className="text-sm font-medium text-slate-500">Drafts to approve</div>
            <div className="mt-1 text-3xl font-semibold tabular-nums text-teal-700">{draftTotal}</div>
            <div className="text-sm text-slate-500">Review &amp; send →</div>
          </Card>
        </Link>
        <Link href="/inbox">
          <Card className="h-full p-5 hover:border-teal-400">
            <div className="text-sm font-medium text-slate-500">Faxes to file</div>
            <div className="mt-1 text-3xl font-semibold tabular-nums text-teal-700">{inbox.length}</div>
            <div className="text-sm text-slate-500">{inbox.filter((d) => d.status === "NEEDS_REVIEW").length} need manual review →</div>
          </Card>
        </Link>
      </div>

      {stalled.length > 0 && (
        <Card className="mb-5 border-rose-200">
          <CardHeader title="Stalled — nothing back after repeated requests" count={stalled.length} tone="rose" />
          <ul className="divide-y divide-slate-100">
            {stalled.map((w) => (
              <Row key={w.itemId} w={w}>
                <Link href={`/cases/${w.patientId}`} className="btn-secondary">
                  Log a call
                </Link>
                <ActionButton action={setItemStatus.bind(null, w.itemId, "DONE", undefined)} variant="secondary">
                  Received
                </ActionButton>
              </Row>
            ))}
          </ul>
        </Card>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader title="Clearances & H&Ps to chase" count={clearances.length} />
          {clearances.length ? (
            <ul className="divide-y divide-slate-100">
              {clearances.slice(0, 10).map((w) => (
                <Row key={w.itemId} w={w}>
                  {w.status === "OPEN" ? <Badge tone="amber">Not requested</Badge> : <Badge tone="sky">Requested</Badge>}
                </Row>
              ))}
            </ul>
          ) : (
            <Empty>Nothing to chase.</Empty>
          )}
        </Card>

        <Card>
          <CardHeader title="Prior auths pending" count={auths.length} />
          {auths.length ? (
            <ul className="divide-y divide-slate-100">
              {auths.map((w) => (
                <Row key={w.itemId} w={w}>{w.note?.includes("DENIED") ? <Badge tone="rose">Denied — reconsideration</Badge> : w.status === "OPEN" ? <Badge tone="amber">Not submitted</Badge> : <Badge tone="sky">Submitted</Badge>}</Row>
              ))}
            </ul>
          ) : (
            <Empty>No prior auths outstanding.</Empty>
          )}
        </Card>

        <Card>
          <CardHeader title="Messages to approve" count={draftTotal} right={<Link href="/approvals" className="btn-primary !min-h-[36px]">Review all</Link>} />
          {drafts.length ? (
            <ul className="divide-y divide-slate-100">
              {drafts.map((d) => (
                <li key={d.kind} className="flex items-center justify-between px-5 py-3 text-[15px]">
                  {KIND_LABEL[d.kind as MessageKind]}
                  <span className="font-semibold tabular-nums">{d._count}</span>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>All caught up.</Empty>
          )}
        </Card>

        <Card>
          <CardHeader title="Lenses to confirm or order" count={lensRows.length} right={<Link href="/lenses" className="text-sm font-medium text-teal-700 hover:underline">Lens list →</Link>} />
          {lensRows.length ? (
            <ul className="divide-y divide-slate-100">
              {toOrder.map((r) => (
                <li key={r.id} className="flex items-center justify-between gap-3 px-5 py-3">
                  <div>
                    <PatientLink id={r.patientId}>
                      {r.patient.lastName}, {r.patient.firstName}
                    </PatientLink>
                    <div className="text-sm text-slate-500">
                      {r.eye} · <span className="font-mono">{r.lensModel} {r.lensPower} {r.lensCyl ?? ""}</span> · {relDays(r.r.daysToSurgery)}
                    </div>
                  </div>
                  <Badge tone="rose">{ALLOC_LABEL[r.alloc]}</Badge>
                </li>
              ))}
              {toConfirm.map((r) => (
                <li key={r.id} className="flex items-center justify-between gap-3 px-5 py-3">
                  <div>
                    <PatientLink id={r.patientId}>
                      {r.patient.lastName}, {r.patient.firstName}
                    </PatientLink>
                    <div className="text-sm text-slate-500">
                      {r.eye} · <span className="font-mono">{r.lensModel} {r.lensPower} {r.lensCyl ?? ""}</span> · {relDays(r.r.daysToSurgery)}
                    </div>
                  </div>
                  <ActionButton action={confirmLens.bind(null, r.id)} variant="secondary">
                    Confirm pulled
                  </ActionButton>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>All lenses confirmed.</Empty>
          )}
        </Card>
      </div>

      {dueSoon.length > 0 && (
        <Card className="mt-5">
          <CardHeader title="Other items now due" count={dueSoon.length} tone="amber" />
          <ul className="divide-y divide-slate-100">
            {dueSoon.slice(0, 12).map((w) => (
              <Row key={w.itemId} w={w}>
                {w.severity === "critical" && <Badge tone="rose">2-day</Badge>}
                {w.severity === "high" && <Badge tone="amber">5-day</Badge>}
                {w.itemKey === "ride_home" || w.itemKey.includes("reminder") || w.itemKey === "drops_sent" ? (
                  <Link href={w.itemKey === "ride_home" ? `/cases/${w.patientId}` : "/approvals"} className="btn-secondary">
                    {w.itemKey === "ride_home" ? "Confirm ride" : "See draft"}
                  </Link>
                ) : (
                  <ActionButton action={setItemStatus.bind(null, w.itemId, "DONE", undefined)} variant="secondary">
                    Mark done
                  </ActionButton>
                )}
              </Row>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}
