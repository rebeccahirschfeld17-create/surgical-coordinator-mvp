"use client";
import { useRef, useState, useTransition } from "react";
import { askProtocol, generateHandoff, importSchedule, previewSchedule } from "@/lib/actions-tools";
import type { Answer } from "@/lib/protocols";
import type { ImportPreview } from "@/lib/schedule";
import { CopyButton } from "./client";

// ---------------- Protocol Q&A ----------------
type Turn = { q: string; a?: Answer };
const EXAMPLES = [
  "What does Dr. Okafor need before a toric case?",
  "Does Humana need prior auth for each eye?",
  "When does payment have to be collected for a premium lens?",
  "What are Dr. Ramos's pre-op drops?",
  "What if a patient has no ride?",
  "Can patients drive themselves home if they feel fine?",
  "What's the parking validation policy?",
];

export function ProtocolChat({ aiOn }: { aiOn: boolean }) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [q, setQ] = useState("");
  const [pending, start] = useTransition();
  const end = useRef<HTMLDivElement>(null);
  const ask = (question: string) => {
    if (!question.trim()) return;
    setTurns((t) => [...t, { q: question }]);
    setQ("");
    start(async () => {
      const a = await askProtocol(question);
      setTurns((t) => t.map((x, i) => (i === t.length - 1 ? { ...x, a } : x)));
      setTimeout(() => end.current?.scrollIntoView({ behavior: "smooth" }), 50);
    });
  };
  return (
    <div className="flex flex-col gap-4">
      {turns.length === 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="mb-3 text-sm font-medium text-slate-600">Try asking:</div>
          <div className="flex flex-wrap gap-2">
            {EXAMPLES.map((e) => (
              <button key={e} className="btn-secondary !min-h-[36px] text-left !font-normal" onClick={() => ask(e)}>
                {e}
              </button>
            ))}
          </div>
        </div>
      )}
      {turns.map((t, i) => (
        <div key={i} className="space-y-3">
          <div className="ml-auto w-fit max-w-[80%] rounded-2xl rounded-br-sm bg-teal-700 px-4 py-2.5 text-[15px] text-white">{t.q}</div>
          <div className="max-w-[90%] rounded-2xl rounded-bl-sm border border-slate-200 bg-white px-5 py-4 shadow-sm">
            {!t.a ? (
              <div className="text-slate-500">Searching the practice&apos;s documents…</div>
            ) : (
              <>
                {!t.a.found && <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-amber-700">Not in the documents</div>}
                <div className="whitespace-pre-wrap text-[15px] leading-relaxed text-slate-800">{t.a.answer}</div>
                {t.a.citations.length > 0 && (
                  <div className="mt-3 border-t border-slate-100 pt-3">
                    <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-400">Sources</div>
                    <ol className="space-y-1 text-sm">
                      {t.a.citations.map((c, j) => (
                        <li key={c.id}>
                          <details>
                            <summary className="cursor-pointer text-slate-700">
                              [{j + 1}] <span className="font-medium">{c.docTitle}</span> › {c.heading} <span className="text-xs text-slate-400">({c.doc})</span>
                            </summary>
                            <pre className="mt-1 whitespace-pre-wrap rounded bg-slate-50 p-2 font-sans text-xs text-slate-600">{c.text}</pre>
                          </details>
                        </li>
                      ))}
                    </ol>
                  </div>
                )}
                <div className="mt-2 text-xs text-slate-400">{t.a.mode === "ai" ? "AI answer, restricted to the cited documents" : "Exact excerpts (keyword search)"}</div>
              </>
            )}
          </div>
        </div>
      ))}
      <div ref={end} />
      <form
        className="sticky bottom-4 flex gap-2 rounded-xl border border-slate-200 bg-white p-2 shadow-md"
        onSubmit={(e) => {
          e.preventDefault();
          ask(q);
        }}
      >
        <input className="input border-0 focus:ring-0" placeholder="Ask about a surgeon's protocol, payer rule, or practice policy…" value={q} onChange={(e) => setQ(e.target.value)} disabled={pending} />
        <button className="btn-primary" disabled={pending || !q.trim()}>
          Ask
        </button>
      </form>
      {!aiOn && <p className="text-xs text-slate-500">AI is off, so answers are the best-matching document excerpts, quoted verbatim.</p>}
    </div>
  );
}

// ---------------- Schedule upload ----------------
const ACTION_STYLE: Record<string, string> = {
  "new patient": "bg-emerald-50 text-emerald-800",
  "new case": "bg-emerald-50 text-emerald-800",
  update: "bg-sky-50 text-sky-800",
  "no change": "bg-slate-100 text-slate-600",
  error: "bg-rose-50 text-rose-800",
};

export function ScheduleUpload() {
  const [csv, setCsv] = useState("");
  const [fileName, setFileName] = useState<string | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const load = (text: string, name: string) => {
    setCsv(text);
    setFileName(name);
    setResult(null);
    start(async () => setPreview(await previewSchedule(text)));
  };
  const actionable = preview?.rows.filter((r) => r.action !== "error" && r.action !== "no change").length ?? 0;

  return (
    <div className="space-y-5">
      <div className="rounded-xl border-2 border-dashed border-slate-300 bg-white p-8 text-center">
        <div className="text-[15px] text-slate-700">Export the surgery schedule from your EHR as CSV and drop it here.</div>
        <div className="mt-4 flex flex-wrap justify-center gap-3">
          <label className="btn-primary cursor-pointer">
            Choose CSV file
            <input
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (f) load(await f.text(), f.name);
                e.target.value = "";
              }}
            />
          </label>
          <button className="btn-secondary" onClick={async () => load(await (await fetch("/api/sample-schedule")).text(), "sample surgery-schedule-export.csv")}>
            Load sample export
          </button>
          <a className="btn-ghost" href="/api/sample-schedule">
            Download sample
          </a>
        </div>
      </div>

      {pending && !preview && <div className="text-slate-500">Reading file…</div>}
      {preview && (
        <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-3.5">
            <div>
              <div className="font-semibold">Preview — {fileName}</div>
              <div className="text-sm text-slate-500">Nothing has changed yet. Review, then import.</div>
            </div>
            <button
              className="btn-primary"
              disabled={pending || !actionable}
              onClick={() =>
                start(async () => {
                  const r = await importSchedule(csv);
                  if (!r.ok) setResult(r.errors.join(" "));
                  else {
                    setResult(`Imported: ${r.created} new case(s), ${r.updated} updated, ${r.skipped} row(s) skipped. Checklists built automatically; ${r.drafts} new draft message(s) are waiting in Approvals.`);
                    setPreview(await previewSchedule(csv));
                  }
                })
              }
            >
              {pending ? "Importing…" : `Import ${actionable} row(s)`}
            </button>
          </div>
          {preview.errors.map((e) => (
            <div key={e} className="m-5 rounded-lg bg-rose-50 p-3 text-sm text-rose-800">
              {e}
            </div>
          ))}
          {preview.rows.length > 0 && (
            <table className="w-full text-sm">
              <thead className="bg-slate-50">
                <tr>
                  <th className="th">Line</th>
                  <th className="th">Patient</th>
                  <th className="th">MRN</th>
                  <th className="th">Eye</th>
                  <th className="th">Date</th>
                  <th className="th">Action</th>
                  <th className="th">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {preview.rows.map((r) => (
                  <tr key={r.line}>
                    <td className="td text-slate-400">{r.line}</td>
                    <td className="td font-medium">{r.name}</td>
                    <td className="td font-mono text-xs">{r.mrn}</td>
                    <td className="td font-mono">{r.eye}</td>
                    <td className="td">{r.date}</td>
                    <td className="td">
                      <span className={`rounded-md px-2 py-0.5 text-xs font-semibold ${ACTION_STYLE[r.action]}`}>{r.action}</span>
                    </td>
                    <td className="td text-slate-600">{r.error ?? r.changes.join("; ")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
      {result && <div className="rounded-lg bg-emerald-50 p-4 text-[15px] text-emerald-900 ring-1 ring-emerald-200">{result}</div>}
    </div>
  );
}

// ---------------- Handoff ----------------
export function HandoffPanel({ initial, aiOn }: { initial: string; aiOn: boolean }) {
  const [text, setText] = useState(initial);
  const [mode, setMode] = useState<"template" | "ai">("template");
  const [pending, start] = useTransition();
  return (
    <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3.5">
        <div className="text-sm text-slate-500">{mode === "ai" ? "AI-condensed from the facts below — check before sharing." : "Generated from live case data."} You can edit before copying.</div>
        <div className="flex gap-2">
          <button className="btn-secondary" disabled={pending} onClick={() => start(async () => { const r = await generateHandoff(false); setText(r.text); setMode(r.mode); })}>
            Refresh
          </button>
          {aiOn && (
            <button className="btn-secondary" disabled={pending} onClick={() => start(async () => { const r = await generateHandoff(true); setText(r.text); setMode(r.mode); })}>
              ✨ Condense with AI
            </button>
          )}
          <CopyButton text={text} label="Copy handoff" className="!bg-teal-700 !text-white hover:!bg-teal-800" />
        </div>
      </div>
      <textarea className="block min-h-[520px] w-full resize-y rounded-b-xl border-0 p-5 font-mono text-[14px] leading-relaxed focus:outline-none" value={pending ? "Generating…" : text} onChange={(e) => setText(e.target.value)} />
    </div>
  );
}
