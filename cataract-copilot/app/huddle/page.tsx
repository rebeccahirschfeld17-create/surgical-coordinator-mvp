import { loadUpcomingCases } from "@/lib/queries";
import { huddle, nextSurgeryDay } from "@/lib/worklist";
import { addDays, fmtDay, fmtTime, today } from "@/lib/dates";
import { PageHeader, Empty, LangBadge } from "@/components/ui";
import { PrintButton } from "@/components/client";
import Link from "next/link";

const COLOR = {
  green: { row: "border-l-emerald-500", chip: "bg-emerald-100 text-emerald-800", label: "GREEN" },
  yellow: { row: "border-l-amber-400", chip: "bg-amber-100 text-amber-900", label: "YELLOW" },
  red: { row: "border-l-rose-500", chip: "bg-rose-100 text-rose-800", label: "RED" },
};

export default async function Huddle() {
  const rows = await loadUpcomingCases();
  const day = nextSurgeryDay(rows);
  const lines = day === null ? [] : huddle(rows.filter((r) => r.r.daysToSurgery === day));
  const date = day === null ? null : addDays(today(), day);
  const counts = { green: 0, yellow: 0, red: 0 };
  lines.forEach((l) => counts[l.color]++);
  return (
    <>
      <PageHeader
        title="Night-before huddle"
        subtitle={date ? `${fmtDay(date, { weekday: "long", year: "numeric" })} · ${lines.length} cases · ${counts.green} green, ${counts.yellow} yellow, ${counts.red} red` : "No upcoming cases"}
        actions={<PrintButton />}
      />
      {!lines.length ? (
        <Empty>No cases scheduled.</Empty>
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white print:rounded-none print:border-slate-400">
          <table className="w-full text-[15px] print:text-[12px]">
            <thead className="border-b border-slate-200 bg-slate-50">
              <tr>
                <th className="th w-24">Status</th>
                <th className="th w-24">Arrive</th>
                <th className="th">Patient</th>
                <th className="th">Eye · Lens</th>
                <th className="th">Surgeon</th>
                <th className="th">What&apos;s outstanding</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {lines
                .sort((a, b) => a.row.arrivalTime.localeCompare(b.row.arrivalTime))
                .map((l) => (
                  <tr key={l.row.id} className={`border-l-4 ${COLOR[l.color].row} break-inside-avoid`}>
                    <td className="td">
                      <span className={`rounded px-2 py-1 text-xs font-bold ${COLOR[l.color].chip} print:border print:border-current`}>{COLOR[l.color].label}</span>
                    </td>
                    <td className="td font-semibold tabular-nums">{fmtTime(l.row.arrivalTime)}</td>
                    <td className="td">
                      <Link href={`/cases/${l.row.patientId}`} className="font-medium hover:text-teal-700 print:no-underline">
                        {l.row.patient.lastName}, {l.row.patient.firstName}
                      </Link>
                      <div className="mt-0.5 flex gap-1 text-xs text-slate-500">
                        DOB {l.row.patient.dob} <LangBadge lang={l.row.patient.preferredLanguage} />
                      </div>
                    </td>
                    <td className="td text-sm">
                      <span className="font-mono font-semibold">{l.row.eye}</span> · {l.row.lensType.name.split(" (")[0]}
                      <div className="font-mono text-xs text-slate-500">
                        {l.row.lensModel} {l.row.lensPower} {l.row.lensCyl ?? ""}
                      </div>
                    </td>
                    <td className="td text-sm">{l.row.patient.surgeon.name}</td>
                    <td className="td text-sm">
                      {l.reasons.length ? (
                        <ul className="space-y-0.5">
                          {l.reasons.map((r) => (
                            <li key={r} className={l.color === "red" ? "text-rose-800" : "text-amber-900"}>
                              • {r}
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <span className="text-emerald-700">All items complete{l.row.patient.rideHomeName ? ` · ride: ${l.row.patient.rideHomeName}` : ""}</span>
                      )}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-4 text-xs text-slate-500">
        RED = a blocking item is missing (clearance, H&amp;P, prior auth, consent, lens, financial, or no ride). YELLOW = only reminders/ride confirmation outstanding. Administrative readiness only — not a clinical assessment. Printed{" "}
        {new Date().toLocaleString("en-US")}.
      </p>
    </>
  );
}
