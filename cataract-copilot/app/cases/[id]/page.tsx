import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { readiness, STATUS_STYLE } from "@/lib/readiness";
import { allocate, ALLOC_LABEL } from "@/lib/inventory";
import { isPatientScoped } from "@/lib/rules";
import { caseInclude } from "@/lib/queries";
import { ageOn, fmtDateTime, fmtDay, fmtTime, today } from "@/lib/dates";
import { setItemStatus, confirmLens } from "@/lib/actions";
import { KIND_LABEL, type MessageKind } from "@/lib/templates";
import { Badge, Card, CardHeader, EYE, LangBadge, LensBadge, Progress, StatusChip, Empty } from "@/components/ui";
import { ActionButton, CopyButton } from "@/components/client";
import { CallNoteForm, RideControl } from "@/components/forms";

const CHASEABLE = new Set(["pcp_clearance", "hp_on_file", "prior_auth", "okafor_oct", "ramos_ekg"]);
const ALLOC_TONE = { in_stock: "emerald", on_order: "amber", backordered: "rose", not_stocked: "rose" } as const;

export default async function CaseDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const patient = await db.patient.findUnique({
    where: { id },
    include: {
      payer: true,
      surgeon: true,
      cases: { include: caseInclude, orderBy: { surgeryDate: "asc" } },
      activity: { orderBy: { createdAt: "desc" }, take: 40 },
      messages: { orderBy: { createdAt: "desc" } },
      callNotes: { orderBy: { createdAt: "desc" } },
      documents: { orderBy: { receivedAt: "desc" } },
    },
  });
  if (!patient) notFound();
  const inventory = await db.lensInventory.findMany();
  const allUpcoming = await db.surgeryCase.findMany({ where: { status: "SCHEDULED", surgeryDate: { gte: today() } } });
  const alloc = allocate(allUpcoming.map((c) => ({ caseId: c.id, surgeryDate: c.surgeryDate, lensModel: c.lensModel, lensPower: c.lensPower, lensCyl: c.lensCyl })), inventory);

  const drafts = patient.messages.filter((m) => m.status === "DRAFT");
  const sent = patient.messages.filter((m) => m.status === "SENT");
  const age = ageOn(patient.dob, today());
  const reqs: string[] = JSON.parse(patient.surgeon.preOpRequirements);

  return (
    <>
      <div className="mb-2 text-sm">
        <Link href="/cases" className="text-slate-500 hover:text-teal-700">
          ← Case board
        </Link>
      </div>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-3 text-2xl font-semibold text-slate-900">
            {patient.firstName} {patient.lastName}
            <LangBadge lang={patient.preferredLanguage} />
            {patient.onAnticoagulant && <Badge tone="rose">On anticoagulant</Badge>}
          </h1>
          <div className="mt-1.5 flex flex-wrap gap-x-5 gap-y-1 text-[15px] text-slate-600">
            <span>DOB {patient.dob} ({age})</span>
            <span>MRN {patient.mrn}</span>
            <span>{patient.phone}</span>
            <span>{patient.surgeon.name}</span>
            <span>{patient.payer.name}</span>
          </div>
          <div className="mt-1 text-sm text-slate-500">
            PCP: {patient.pcpName} · fax {patient.pcpFax}
          </div>
        </div>
        <Card className="px-4 py-3">
          <div className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">Ride home</div>
          <RideControl patientId={patient.id} status={patient.rideHomeStatus} name={patient.rideHomeName} />
        </Card>
      </div>

      {/* Both eyes side by side */}
      <div className="grid gap-5 lg:grid-cols-2">
        {patient.cases.map((c) => {
          const r = readiness(c);
          const a = alloc.get(c.id);
          const groups = [...new Set(c.checklist.filter((i) => i.status !== "NA").map((i) => i.group))];
          return (
            <Card key={c.id}>
              <div className={`flex items-start justify-between rounded-t-xl border-b border-slate-100 px-5 py-4`}>
                <div>
                  <div className="text-lg font-semibold">{EYE[c.eye]}</div>
                  <div className="text-[15px] text-slate-600">
                    {fmtDay(c.surgeryDate, { year: "numeric" })} · arrive {fmtTime(c.arrivalTime)}
                    <span className="ml-2 text-slate-400">({r.daysToSurgery < 0 ? "past" : r.daysToSurgery === 0 ? "today" : `${r.daysToSurgery} days`})</span>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                    <LensBadge lensKey={c.lensType.key} />
                    <span className="font-mono text-slate-700">
                      {c.lensModel} {c.lensPower} D {c.lensCyl ?? ""}
                    </span>
                    {a && <Badge tone={ALLOC_TONE[a]}>{ALLOC_LABEL[a]}</Badge>}
                  </div>
                  {c.lensType.oopPrice > 0 && <div className="mt-1 text-xs text-slate-500">Out-of-pocket: ${c.lensType.oopPrice.toLocaleString()} per eye</div>}
                </div>
                <div className="text-right">
                  <StatusChip status={r.status} />
                  <div className="mt-2">
                    <Progress pct={r.pct} status={r.status} />
                  </div>
                </div>
              </div>
              <div className="divide-y divide-slate-100">
                {groups.map((g) => (
                  <div key={g} className="px-5 py-3">
                    <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-400">{g}</div>
                    {c.checklist
                      .filter((i) => i.group === g && i.status !== "NA")
                      .map((i) => {
                        const flag = r.flags.find((f) => f.itemKey === i.key);
                        return (
                          <div key={i.id} className="flex items-start gap-3 py-2">
                            <span
                              className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-sm font-bold ${
                                i.status === "DONE" ? "bg-emerald-100 text-emerald-700" : i.status === "IN_PROGRESS" ? "bg-sky-100 text-sky-700" : flag ? "bg-rose-100 text-rose-700" : "bg-slate-100 text-slate-400"
                              }`}
                            >
                              {i.status === "DONE" ? "✓" : i.status === "IN_PROGRESS" ? "…" : flag ? "!" : ""}
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className={`text-[15px] ${i.status === "DONE" ? "text-slate-500" : "text-slate-900"}`}>
                                {i.label}
                                {isPatientScoped(i.key) && patient.cases.length > 1 && <span className="ml-2 text-xs text-slate-400">both eyes</span>}
                              </div>
                              <div className="text-xs text-slate-500">
                                {i.status === "DONE" && i.completedAt && `Done ${fmtDateTime(i.completedAt)} by ${i.completedBy}`}
                                {i.status === "IN_PROGRESS" && i.startedAt && (
                                  <span className={r.stalled.includes(i) ? "font-semibold text-rose-700" : ""}>
                                    Requested {fmtDateTime(i.startedAt)}
                                    {r.stalled.includes(i) && " — stalled"}
                                  </span>
                                )}
                                {flag && i.status !== "IN_PROGRESS" && <span className="font-medium text-rose-700">Due — {flag.tier} flag</span>}
                                {i.note && <span className="block text-slate-500">{i.note}</span>}
                              </div>
                            </div>
                            <div className="flex shrink-0 gap-1.5">
                              {i.status !== "DONE" ? (
                                <>
                                  {i.key === "lens_in_inventory" && a === "in_stock" ? (
                                    <ActionButton action={confirmLens.bind(null, c.id)} variant="primary" className="!min-h-[34px] !px-3">
                                      Confirm pulled
                                    </ActionButton>
                                  ) : (
                                    <ActionButton action={setItemStatus.bind(null, i.id, "DONE", undefined)} variant="secondary" className="!min-h-[34px] !px-3">
                                      Mark done
                                    </ActionButton>
                                  )}
                                  {i.status === "OPEN" && CHASEABLE.has(i.key) && (
                                    <ActionButton action={setItemStatus.bind(null, i.id, "IN_PROGRESS", undefined)} variant="ghost" className="!min-h-[34px] !px-2" title="Mark as being chased">
                                      Chasing
                                    </ActionButton>
                                  )}
                                </>
                              ) : (
                                <ActionButton action={setItemStatus.bind(null, i.id, "OPEN", undefined)} variant="ghost" className="!min-h-[34px] !px-2 text-xs">
                                  Undo
                                </ActionButton>
                              )}
                            </div>
                          </div>
                        );
                      })}
                  </div>
                ))}
              </div>
            </Card>
          );
        })}
      </div>

      <div className="mt-6 grid gap-5 lg:grid-cols-[1.2fr_1fr]">
        <div className="space-y-5">
          <Card>
            <CardHeader title="Call note" />
            <div className="p-5">
              <CallNoteForm patientId={patient.id} />
              <div className="mt-4 space-y-3">
                {patient.callNotes.map((n) => (
                  <div key={n.id} className="rounded-lg bg-slate-50 p-3">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="text-[15px] text-slate-900">{n.summary}</div>
                        <div className="mt-1 text-xs text-slate-500">
                          {fmtDateTime(n.createdAt)} · {n.author}
                        </div>
                      </div>
                      <CopyButton text={`${fmtDateTime(n.createdAt)} — ${n.summary} (${n.author})`} label="Copy for EHR" className="!min-h-[34px] shrink-0 !px-3" />
                    </div>
                    <details className="mt-1 text-xs text-slate-500">
                      <summary className="cursor-pointer">Original note</summary>
                      <p className="mt-1 whitespace-pre-wrap">{n.raw}</p>
                    </details>
                  </div>
                ))}
              </div>
            </div>
          </Card>

          <Card>
            <CardHeader
              title="Activity log"
              right={<CopyButton text={patient.activity.map((a) => `${fmtDateTime(a.createdAt)} ${a.actor}: ${a.detail}`).join("\n")} label="Copy all for EHR" className="!min-h-[34px] !px-3" />}
            />
            <ul className="max-h-[420px] divide-y divide-slate-100 overflow-y-auto">
              {patient.activity.map((a) => (
                <li key={a.id} className="flex gap-3 px-5 py-2.5 text-sm">
                  <span className="w-28 shrink-0 text-slate-400">{fmtDateTime(a.createdAt)}</span>
                  <span className="text-slate-700">
                    <span className="font-medium text-slate-900">{a.actor}</span> · {a.detail}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        </div>

        <div className="space-y-5">
          <Card>
            <CardHeader title="Drafted messages" count={drafts.length} right={<Link href="/approvals" className="text-sm font-medium text-teal-700 hover:underline">Open approvals →</Link>} />
            {drafts.length ? (
              <ul className="divide-y divide-slate-100">
                {drafts.map((m) => (
                  <li key={m.id} className="px-5 py-3">
                    <div className="flex items-center gap-2 text-[15px] font-medium">
                      {KIND_LABEL[m.kind as MessageKind]} {m.language === "es" && <Badge tone="violet">ES</Badge>}
                    </div>
                    <div className="text-sm text-slate-500">To {m.recipientName} · awaiting approval</div>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty>No drafts waiting.</Empty>
            )}
            {sent.length > 0 && (
              <div className="border-t border-slate-100 px-5 py-3">
                <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-400">Sent</div>
                {sent.map((m) => (
                  <div key={m.id} className="py-1 text-sm text-slate-600">
                    {KIND_LABEL[m.kind as MessageKind]} → {m.recipientName} <span className="text-slate-400">· {m.sentAt && fmtDateTime(m.sentAt)} by {m.approvedBy}</span>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card>
            <CardHeader title="Documents received" count={patient.documents.length} />
            {patient.documents.length ? (
              <ul className="divide-y divide-slate-100">
                {patient.documents.map((d) => (
                  <li key={d.id} className="px-5 py-3 text-sm">
                    <div className="font-medium">{d.fromName}</div>
                    <div className="text-slate-500">
                      {d.docType} · {fmtDateTime(d.receivedAt)} · filed by {d.resolvedBy}
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty>None filed yet. Matching faxes appear in the Document inbox.</Empty>
            )}
          </Card>

          <Card>
            <CardHeader title={`${patient.surgeon.name} — protocol`} />
            <div className="space-y-2 px-5 py-4 text-sm text-slate-700">
              <div>
                <span className="font-semibold">Pre-op drops:</span> {patient.surgeon.preOpDrops}
              </div>
              <div>
                <span className="font-semibold">Post-op drops:</span> {patient.surgeon.postOpDrops}
              </div>
              <ul className="list-disc pl-5 text-slate-600">
                {reqs.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
              <div className="text-xs text-slate-400">From the practice&apos;s protocol on file. The app does not generate clinical instructions.</div>
            </div>
          </Card>
        </div>
      </div>
      <p className="mt-6 text-xs text-slate-400">Status legend: {Object.values(STATUS_STYLE).map((s) => s.label).join(" · ")}. The EHR remains the system of record.</p>
    </>
  );
}
