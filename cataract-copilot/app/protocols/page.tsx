import { aiEnabled } from "@/lib/ai";
import { loadSections } from "@/lib/protocols";
import { PageHeader } from "@/components/ui";
import { ProtocolChat } from "@/components/tools";

export default function Protocols() {
  const docs = [...new Map(loadSections().map((s) => [s.doc, s.docTitle])).entries()];
  return (
    <div className="max-w-3xl">
      <PageHeader title="Protocol Q&A" subtitle="Answers come only from the practice's own documents, with citations. If it isn't written down, the copilot says so." />
      <div className="mb-5 flex flex-wrap gap-2 text-xs text-slate-500">
        <span className="font-medium">Documents on file:</span>
        {docs.map(([f, t]) => (
          <span key={f} className="rounded-md bg-white px-2 py-1 ring-1 ring-slate-200">
            {t}
          </span>
        ))}
      </div>
      <ProtocolChat aiOn={aiEnabled()} />
    </div>
  );
}
