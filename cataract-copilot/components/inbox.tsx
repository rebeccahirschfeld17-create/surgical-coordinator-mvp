"use client";
import { useState, useTransition } from "react";
import { confirmDocument, dismissDocument, rematchDocument, sendToReview } from "@/lib/actions";

export type DocView = {
  id: string;
  fromName: string;
  fromFax: string;
  pages: number;
  received: string;
  text: string;
  docType: string;
  docTypeLabel: string;
  status: string;
  suggestedPatientId: string | null;
  suggestion: string | null; // "Clearance received for M.R. — mark done?"
  itemKey: string | null;
  itemLabel: string | null;
  confidence: number;
  reason: string;
  matchedBy: string;
};

export type PatientOpt = { id: string; label: string };
export type ItemOpt = { key: string; label: string };

export function DocCard({ d, patients, items, docTypes, aiOn }: { d: DocView; patients: PatientOpt[]; items: ItemOpt[]; docTypes: ItemOpt[]; aiOn: boolean }) {
  const [mode, setMode] = useState<"view" | "reassign" | "dismiss">(d.suggestedPatientId ? "view" : "reassign");
  const [pid, setPid] = useState(d.suggestedPatientId ?? "");
  const [item, setItem] = useState(d.itemKey ?? "");
  const [type, setType] = useState(d.docType);
  const [reason, setReason] = useState("");
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const conf = Math.round(d.confidence * 100);
  const confTone = conf >= 85 ? "bg-emerald-50 text-emerald-800" : conf >= 60 ? "bg-amber-50 text-amber-900" : "bg-rose-50 text-rose-800";

  return (
    <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 px-5 py-3.5">
        <div>
          <div className="flex items-center gap-2 font-semibold text-slate-900">
            <span aria-hidden>📠</span> {d.fromName}
            <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">{d.docTypeLabel}</span>
          </div>
          <div className="text-sm text-slate-500">
            {d.fromFax} · {d.pages} page{d.pages > 1 ? "s" : ""} · received {d.received}
          </div>
        </div>
        {aiOn && (
          <button className="btn-ghost !min-h-[34px] text-sm" disabled={pending} onClick={() => start(async () => void (await rematchDocument(d.id)))}>
            ↻ Re-match with AI
          </button>
        )}
      </div>

      <div className="px-5 py-3">
        <button className="text-sm font-medium text-teal-700 hover:underline" onClick={() => setOpen(!open)}>
          {open ? "Hide fax text" : "Show fax text"}
        </button>
        {open && <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap rounded-lg bg-slate-50 p-3 font-mono text-xs leading-relaxed text-slate-700">{d.text}</pre>}
      </div>

      {mode === "view" && d.suggestion && (
        <div className="mx-5 mb-4 rounded-lg bg-teal-50/60 p-4 ring-1 ring-teal-100">
          <div className="text-[15px] font-medium text-slate-900">{d.suggestion}</div>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-600">
            <span className={`rounded px-1.5 py-0.5 font-semibold ${confTone}`}>{conf}% match</span>
            <span>{d.reason}</span>
            <span className="text-slate-400">· {d.matchedBy === "ai" ? "AI match" : "rule-based match"}</span>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <button className="btn-primary" disabled={pending} onClick={() => start(() => confirmDocument(d.id, d.suggestedPatientId!, d.itemKey, d.docType))}>
              {pending ? "Working…" : "Confirm"}
            </button>
            <button className="btn-secondary" onClick={() => setMode("reassign")}>
              Reassign
            </button>
            <button className="btn-ghost" onClick={() => setMode("dismiss")}>
              Dismiss
            </button>
          </div>
        </div>
      )}

      {mode === "reassign" && (
        <div className="mx-5 mb-4 rounded-lg bg-slate-50 p-4 ring-1 ring-slate-200">
          {!d.suggestedPatientId && <div className="mb-3 text-sm font-medium text-rose-800">No confident match ({d.reason}). Choose the patient manually, or send to review.</div>}
          <div className="grid gap-3 md:grid-cols-3">
            <label className="text-sm">
              <span className="mb-1 block font-medium text-slate-600">Patient</span>
              <select className="input" value={pid} onChange={(e) => setPid(e.target.value)}>
                <option value="">Select patient…</option>
                {patients.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm">
              <span className="mb-1 block font-medium text-slate-600">Document type</span>
              <select className="input" value={type} onChange={(e) => setType(e.target.value)}>
                {docTypes.map((t) => (
                  <option key={t.key} value={t.key}>
                    {t.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm">
              <span className="mb-1 block font-medium text-slate-600">Mark checklist item done</span>
              <select className="input" value={item} onChange={(e) => setItem(e.target.value)}>
                <option value="">— none, just file it —</option>
                {items.map((i) => (
                  <option key={i.key} value={i.key}>
                    {i.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <button className="btn-primary" disabled={!pid || pending} onClick={() => start(() => confirmDocument(d.id, pid, item || null, type))}>
              {pending ? "Working…" : "Assign & file"}
            </button>
            {d.suggestedPatientId && (
              <button className="btn-ghost" onClick={() => setMode("view")}>
                Back
              </button>
            )}
            {d.status !== "NEEDS_REVIEW" && (
              <button className="btn-secondary" disabled={pending} onClick={() => start(() => sendToReview(d.id))}>
                Send to review queue
              </button>
            )}
            <button className="btn-ghost" onClick={() => setMode("dismiss")}>
              Dismiss
            </button>
          </div>
        </div>
      )}

      {mode === "dismiss" && (
        <div className="mx-5 mb-4 flex flex-wrap items-end gap-2 rounded-lg bg-slate-50 p-4 ring-1 ring-slate-200">
          <label className="flex-1 text-sm">
            <span className="mb-1 block font-medium text-slate-600">Reason (optional)</span>
            <input className="input" placeholder="e.g. not our patient, duplicate, junk fax" value={reason} onChange={(e) => setReason(e.target.value)} />
          </label>
          <button className="btn-danger" disabled={pending} onClick={() => start(() => dismissDocument(d.id, reason))}>
            Dismiss fax
          </button>
          <button className="btn-ghost" onClick={() => setMode(d.suggestedPatientId ? "view" : "reassign")}>
            Cancel
          </button>
        </div>
      )}
    </div>
  );
}
