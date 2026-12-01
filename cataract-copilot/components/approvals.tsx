"use client";
import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { approveMany, approveMessage, discardMessage, polishWithAI, refreshDrafts, saveMessage } from "@/lib/actions";

export type DraftView = {
  id: string;
  kind: string;
  kindLabel: string;
  channel: string;
  language: string;
  recipient: string;
  recipientName: string;
  subject: string;
  body: string;
  generatedBy: string;
  patientId: string;
  patientName: string;
  surgery: string;
  createdAt: string;
};

export function ApprovalsQueue({ drafts, aiOn }: { drafts: DraftView[]; aiOn: boolean }) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState<string>("");
  const [pending, start] = useTransition();
  const [notice, setNotice] = useState<string | null>(null);
  const kinds = useMemo(() => [...new Map(drafts.map((d) => [d.kind, d.kindLabel])).entries()], [drafts]);
  const shown = drafts.filter((d) => !filter || d.kind === filter);
  const allShownSelected = shown.length > 0 && shown.every((d) => selected.has(d.id));

  const toggle = (id: string) => {
    const n = new Set(selected);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    setSelected(n);
  };

  return (
    <>
      <div className="sticky top-[32px] z-20 -mx-2 mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white/95 px-4 py-3 shadow-sm backdrop-blur">
        <label className="flex min-h-[40px] cursor-pointer items-center gap-2 text-sm font-medium">
          <input
            type="checkbox"
            className="h-5 w-5 accent-teal-700"
            checked={allShownSelected}
            onChange={() => setSelected(allShownSelected ? new Set() : new Set(shown.map((d) => d.id)))}
          />
          Select all{filter ? " shown" : ""}
        </label>
        <select className="input w-auto" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filter by type">
          <option value="">All types ({drafts.length})</option>
          {kinds.map(([k, l]) => (
            <option key={k} value={k}>
              {l} ({drafts.filter((d) => d.kind === k).length})
            </option>
          ))}
        </select>
        <div className="flex-1" />
        <button
          className="btn-secondary"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const n = await refreshDrafts();
              setNotice(n ? `${n} new draft${n === 1 ? "" : "s"} created.` : "No new drafts needed — everything due has a draft.");
            })
          }
        >
          Check for new drafts
        </button>
        <button
          className="btn-primary"
          disabled={pending || selected.size === 0}
          onClick={() => {
            if (!window.confirm(`Approve and send ${selected.size} message(s)? Each will be logged under your name.`)) return;
            start(async () => {
              const n = await approveMany([...selected]);
              setSelected(new Set());
              setNotice(`${n} message${n === 1 ? "" : "s"} approved and sent (simulated).`);
            });
          }}
        >
          {pending ? "Working…" : `Approve selected (${selected.size})`}
        </button>
      </div>
      {notice && (
        <div className="mb-4 flex items-center justify-between rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-900 ring-1 ring-emerald-200">
          {notice}
          <button className="text-emerald-700 hover:underline" onClick={() => setNotice(null)}>
            Dismiss
          </button>
        </div>
      )}
      {shown.length === 0 && <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center text-slate-500">Nothing waiting for approval. 🎉</div>}
      <div className="space-y-4">
        {shown.map((d) => (
          <DraftCard key={d.id} d={d} checked={selected.has(d.id)} onToggle={() => toggle(d.id)} aiOn={aiOn} />
        ))}
      </div>
    </>
  );
}

function DraftCard({ d, checked, onToggle, aiOn }: { d: DraftView; checked: boolean; onToggle: () => void; aiOn: boolean }) {
  const [body, setBody] = useState(d.body);
  const [editing, setEditing] = useState(false);
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const dirty = body !== d.body;

  return (
    <div className={`rounded-xl border bg-white shadow-sm ${checked ? "border-teal-500 ring-1 ring-teal-500" : "border-slate-200"}`}>
      <div className="flex flex-wrap items-start gap-3 border-b border-slate-100 px-5 py-3.5">
        <input type="checkbox" className="mt-1 h-5 w-5 accent-teal-700" checked={checked} onChange={onToggle} aria-label="Select message" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-slate-900">{d.kindLabel}</span>
            <span className={`rounded-md px-2 py-0.5 text-xs font-semibold ${d.channel === "SMS" ? "bg-indigo-50 text-indigo-700" : "bg-slate-100 text-slate-700"}`}>{d.channel === "SMS" ? "Text" : "Fax"}</span>
            {d.language === "es" && <span className="rounded-md bg-violet-50 px-2 py-0.5 text-xs font-semibold text-violet-700">Español</span>}
            <span className={`rounded-md px-2 py-0.5 text-xs ${d.generatedBy === "ai" ? "bg-teal-50 text-teal-800" : "bg-slate-50 text-slate-500"}`}>{d.generatedBy === "ai" ? "AI-polished" : "Template"}</span>
          </div>
          <div className="mt-0.5 text-sm text-slate-500">
            <Link href={`/cases/${d.patientId}`} className="font-medium text-slate-700 hover:text-teal-700">
              {d.patientName}
            </Link>{" "}
            · surgery {d.surgery} · to {d.recipientName}{d.recipient && ` · ${d.recipient}`}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {aiOn && (
            <button
              className="btn-ghost"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const r = await polishWithAI(d.id);
                  setMsg(r.ok ? "Rewritten by AI — please review before sending." : r.reason ?? "AI unavailable");
                })
              }
            >
              ✨ Polish with AI
            </button>
          )}
          <button className="btn-ghost" onClick={() => setEditing(!editing)}>
            {editing ? "Done editing" : "Edit"}
          </button>
          <button className="btn-danger" disabled={pending} onClick={() => start(() => discardMessage(d.id))}>
            Discard
          </button>
          <button className="btn-primary" disabled={pending} onClick={() => start(() => approveMessage(d.id, dirty ? body : undefined))}>
            {pending ? "Working…" : "Approve & send"}
          </button>
        </div>
      </div>
      <div className="px-5 py-4">
        {editing ? (
          <>
            <textarea className="input min-h-[220px] font-mono text-sm" value={body} onChange={(e) => setBody(e.target.value)} />
            <div className="mt-2 flex items-center gap-2">
              <button className="btn-secondary !min-h-[34px]" disabled={!dirty || pending} onClick={() => start(() => saveMessage(d.id, body))}>
                Save edits
              </button>
              {dirty && <span className="text-xs text-amber-700">Unsaved edits will be sent if you click Approve.</span>}
            </div>
          </>
        ) : (
          <pre className={`whitespace-pre-wrap font-sans text-[15px] leading-relaxed text-slate-700 ${d.channel === "SMS" ? "max-w-xl rounded-2xl rounded-bl-sm bg-slate-100 px-4 py-3" : ""}`}>{body}</pre>
        )}
        {d.channel === "SMS" && <div className="mt-1.5 text-xs text-slate-400">{body.length} characters</div>}
        {msg && <div className="mt-2 text-sm text-teal-800">{msg}</div>}
      </div>
    </div>
  );
}
