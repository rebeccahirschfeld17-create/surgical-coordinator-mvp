import { db } from "@/lib/db";
import { aiEnabled } from "@/lib/ai";
import { fmtDateTime } from "@/lib/dates";
import { initials } from "@/lib/phi";
import { ruleFor, RULES } from "@/lib/rules";
import { DOC_TYPE_LABEL, type DocType } from "@/lib/matching";
import { Card, CardHeader, Empty, PageHeader } from "@/components/ui";
import { DocCard, type DocView } from "@/components/inbox";

function suggestionText(type: DocType, who: string, itemLabel: string | null) {
  switch (type) {
    case "CLEARANCE":
      return `Clearance received for ${who} — mark “PCP clearance” done?`;
    case "HP":
      return `H&P received for ${who} — mark “H&P on file” done?`;
    case "PRIOR_AUTH_APPROVAL":
      return `Prior auth APPROVED for ${who} — mark “Prior auth approved” done?`;
    case "PRIOR_AUTH_DENIAL":
      return `Prior auth DENIED for ${who} — file it and flag the case for follow-up?`;
    default:
      return `Looks like it's for ${who}. File it to their record${itemLabel ? ` and mark “${itemLabel}” done` : ""}?`;
  }
}

export default async function Inbox() {
  const [docs, patients, recent] = await Promise.all([
    db.inboundDocument.findMany({ where: { status: { in: ["NEW", "NEEDS_REVIEW"] } }, orderBy: { receivedAt: "desc" } }),
    db.patient.findMany({ orderBy: { lastName: "asc" } }),
    db.inboundDocument.findMany({ where: { status: { in: ["CONFIRMED", "DISMISSED"] } }, orderBy: { resolvedAt: "desc" }, take: 10, include: { patient: true } }),
  ]);
  const pById = new Map(patients.map((p) => [p.id, p]));
  const view = (d: (typeof docs)[number]): DocView => {
    const p = d.suggestedPatientId ? pById.get(d.suggestedPatientId) : undefined;
    const type = (d.docType ?? "OTHER") as DocType;
    const itemLabel = d.suggestedItemKey ? ruleFor(d.suggestedItemKey)?.label ?? null : null;
    return {
      id: d.id,
      fromName: d.fromName,
      fromFax: d.fromFax,
      pages: d.pages,
      received: fmtDateTime(d.receivedAt),
      text: d.text,
      docType: type,
      docTypeLabel: DOC_TYPE_LABEL[type],
      status: d.status,
      suggestedPatientId: p?.id ?? null,
      suggestion: p ? suggestionText(type, `${initials(p)} (${p.firstName} ${p.lastName}, DOB ${p.dob})`, itemLabel) : null,
      itemKey: d.suggestedItemKey,
      itemLabel,
      confidence: d.confidence ?? 0,
      reason: d.matchReason ?? "",
      matchedBy: d.matchedBy ?? "heuristic",
    };
  };
  const matched = docs.filter((d) => d.status === "NEW" && d.suggestedPatientId).map(view);
  const review = docs.filter((d) => d.status === "NEEDS_REVIEW" || !d.suggestedPatientId).map(view);
  const patientOpts = patients.map((p) => ({ id: p.id, label: `${p.lastName}, ${p.firstName} — DOB ${p.dob}` }));
  const itemOpts = [...RULES.baseItems, ...Object.values(RULES.lensAddOns).flat(), ...Object.values(RULES.surgeonExtras).flat()]
    .filter((i, idx, a) => a.findIndex((x) => x.key === i.key) === idx)
    .map((i) => ({ key: i.key, label: i.label }));
  const typeOpts = Object.entries(DOC_TYPE_LABEL).map(([key, label]) => ({ key, label }));
  const aiOn = aiEnabled();

  return (
    <>
      <PageHeader
        title="Document inbox"
        subtitle="Inbound faxes, matched to a patient and checklist item. Confirming files it here and checks off the item — remember to attach the fax to the EHR chart."
      />
      <h2 className="mb-3 flex items-center gap-2 text-[15px] font-semibold text-slate-700">
        Suggested matches <span className="rounded-full bg-teal-100 px-2 py-0.5 text-xs text-teal-800">{matched.length}</span>
      </h2>
      <div className="space-y-4">
        {matched.map((d) => (
          <DocCard key={d.id} d={d} patients={patientOpts} items={itemOpts} docTypes={typeOpts} aiOn={aiOn} />
        ))}
        {!matched.length && <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-slate-500">No new faxes to file.</div>}
      </div>

      <h2 className="mb-3 mt-8 flex items-center gap-2 text-[15px] font-semibold text-slate-700">
        Needs review — no confident match <span className="rounded-full bg-rose-100 px-2 py-0.5 text-xs text-rose-800">{review.length}</span>
      </h2>
      <div className="space-y-4">
        {review.map((d) => (
          <DocCard key={d.id} d={d} patients={patientOpts} items={itemOpts} docTypes={typeOpts} aiOn={aiOn} />
        ))}
        {!review.length && <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-slate-500">Review queue is empty.</div>}
      </div>

      <Card className="mt-8">
        <CardHeader title="Recently filed" />
        {recent.length ? (
          <ul className="divide-y divide-slate-100">
            {recent.map((d) => (
              <li key={d.id} className="flex justify-between px-5 py-2.5 text-sm">
                <span>
                  {d.fromName} → {d.patient ? `${d.patient.lastName}, ${d.patient.firstName}` : <em className="text-slate-500">dismissed{d.matchReason ? `: ${d.matchReason}` : ""}</em>}
                </span>
                <span className="text-slate-500">
                  {d.resolvedBy} · {d.resolvedAt && fmtDateTime(d.resolvedAt)}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <Empty>Nothing filed yet today.</Empty>
        )}
      </Card>
    </>
  );
}
