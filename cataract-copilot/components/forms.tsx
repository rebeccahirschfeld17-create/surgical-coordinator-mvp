"use client";
import { useState, useTransition } from "react";
import { addCallNote, setRide } from "@/lib/actions";

export function CallNoteForm({ patientId }: { patientId: string }) {
  const [text, setText] = useState("");
  const [pending, start] = useTransition();
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          await addCallNote(patientId, text);
          setText("");
        });
      }}
    >
      <textarea
        className="input min-h-[92px] resize-y"
        placeholder="Type quick notes from the call — e.g. “spoke w/ Kim at Dr Benson's, fax never received, resent, call back Thu”. We'll turn it into a one-line EHR entry."
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <div className="mt-2 flex justify-end">
        <button className="btn-primary" disabled={pending || !text.trim()}>
          {pending ? "Summarizing…" : "Save call note"}
        </button>
      </div>
    </form>
  );
}

export function RideControl({ patientId, status, name }: { patientId: string; status: string; name: string | null }) {
  const [who, setWho] = useState(name ?? "");
  const [pending, start] = useTransition();
  const opts = [
    { v: "CONFIRMED", l: "Confirmed" },
    { v: "UNKNOWN", l: "Not confirmed" },
    { v: "NONE", l: "No ride" },
  ] as const;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="inline-flex overflow-hidden rounded-lg border border-slate-300">
        {opts.map((o) => (
          <button
            key={o.v}
            type="button"
            disabled={pending}
            onClick={() => start(() => setRide(patientId, o.v, who))}
            className={`min-h-[36px] px-3 text-sm font-medium ${status === o.v ? (o.v === "CONFIRMED" ? "bg-emerald-600 text-white" : o.v === "NONE" ? "bg-rose-600 text-white" : "bg-slate-700 text-white") : "bg-white text-slate-700 hover:bg-slate-50"}`}
          >
            {o.l}
          </button>
        ))}
      </div>
      <input className="input w-40 py-1.5 text-sm" placeholder="Driver (e.g. daughter)" value={who} onChange={(e) => setWho(e.target.value)} />
    </div>
  );
}
