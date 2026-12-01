import Link from "next/link";
import { Suspense } from "react";
import { db } from "@/lib/db";
import { loadUpcomingCases, readyMetric } from "@/lib/queries";
import { fmtDay, fmtTime } from "@/lib/dates";
import { Card, LangBadge, LensBadge, PageHeader, Progress, StatusChip, Empty } from "@/components/ui";
import { FilterBar } from "@/components/filters";
import { STATUS_STYLE } from "@/lib/readiness";

export default async function CaseBoard({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const [rows, surgeons, payers, lensTypes] = await Promise.all([
    loadUpcomingCases(),
    db.surgeon.findMany({ orderBy: { name: "asc" } }),
    db.payer.findMany({ orderBy: { name: "asc" } }),
    db.lensType.findMany(),
  ]);
  const m = readyMetric(rows);
  const filtered = rows.filter(
    (c) =>
      (!sp.surgeon || c.patient.surgeon.key === sp.surgeon) &&
      (!sp.payer || c.patient.payer.key === sp.payer) &&
      (!sp.lens || c.lensType.key === sp.lens) &&
      (!sp.status || c.r.status === sp.status) &&
      (sp.stalled !== "1" || c.r.stalled.length > 0),
  );
  const counts = { green: 0, blue: 0, yellow: 0, red: 0 };
  rows.forEach((r) => counts[r.r.status]++);

  return (
    <>
      <PageHeader
        title="Case board"
        subtitle={`${rows.length} upcoming eye cases over the next 3 weeks · ${m.ready48} of ${m.within48} cases in the next 48 hours are fully ready`}
      />
      <div className="mb-5 flex flex-wrap gap-2">
        {(Object.keys(counts) as (keyof typeof counts)[]).map((s) => (
          <Link key={s} href={sp.status === s ? "/cases" : `/cases?status=${s}`} className={`rounded-full ${sp.status === s ? "ring-2 ring-slate-400" : ""}`}>
            <StatusChip status={s} label={`${STATUS_STYLE[s].label}: ${counts[s]}`} />
          </Link>
        ))}
      </div>
      <Suspense>
        <FilterBar
          options={[
            { key: "surgeon", label: "Surgeons", values: surgeons.map((s) => ({ value: s.key, label: s.name })) },
            { key: "payer", label: "Payers", values: payers.map((p) => ({ value: p.key, label: p.name })) },
            { key: "lens", label: "Lens types", values: lensTypes.map((l) => ({ value: l.key, label: l.name })) },
          ]}
        />
      </Suspense>
      <Card className="overflow-hidden">
        <table className="w-full text-[15px]">
          <thead className="border-b border-slate-200 bg-slate-50">
            <tr>
              <th className="th">Surgery</th>
              <th className="th">Patient</th>
              <th className="th">Eye</th>
              <th className="th">Surgeon · Payer</th>
              <th className="th">Lens</th>
              <th className="th">Readiness</th>
              <th className="th">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filtered.map((c) => (
              <tr key={c.id} className="group relative hover:bg-slate-50">
                <td className="td whitespace-nowrap">
                  <div className="font-medium">{fmtDay(c.surgeryDate)}</div>
                  <div className="text-sm text-slate-500">
                    {c.r.daysToSurgery === 0 ? "Today" : c.r.daysToSurgery === 1 ? "Tomorrow" : `${c.r.daysToSurgery} days`} · {fmtTime(c.arrivalTime)}
                  </div>
                </td>
                <td className="td">
                  <Link href={`/cases/${c.patientId}`} className="font-medium text-slate-900 after:absolute after:inset-0 group-hover:text-teal-700">
                    {c.patient.lastName}, {c.patient.firstName}
                  </Link>
                  <div className="mt-0.5 flex gap-1">
                    <LangBadge lang={c.patient.preferredLanguage} />
                  </div>
                </td>
                <td className="td font-mono text-sm">{c.eye}</td>
                <td className="td text-sm">
                  <div>{c.patient.surgeon.name}</div>
                  <div className="text-slate-500">{c.patient.payer.name}</div>
                </td>
                <td className="td">
                  <LensBadge lensKey={c.lensType.key} />
                </td>
                <td className="td">
                  <Progress pct={c.r.pct} status={c.r.status} />
                  <div className="mt-0.5 text-xs text-slate-500">
                    {c.r.done}/{c.r.total} items
                  </div>
                </td>
                <td className="td">
                  <StatusChip status={c.r.status} />
                  {c.r.stalled.length > 0 && <div className="mt-1 text-xs font-semibold text-rose-700">Stalled: {c.r.stalled.map((s) => s.label).join(", ")}</div>}
                  {c.r.flags[0] && !c.r.stalled.length && <div className="mt-1 max-w-[200px] truncate text-xs text-slate-500">{c.r.flags.length} due: {c.r.flags[0].label}</div>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!filtered.length && <Empty>No cases match these filters.</Empty>}
      </Card>
    </>
  );
}
