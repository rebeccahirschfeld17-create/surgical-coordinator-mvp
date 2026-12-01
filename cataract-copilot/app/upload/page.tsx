import { PageHeader } from "@/components/ui";
import { ScheduleUpload } from "@/components/tools";
import { COLUMNS } from "@/lib/schedule";

export default function Upload() {
  return (
    <>
      <PageHeader
        title="Schedule upload"
        subtitle="Import your EHR's surgery-schedule export. New cases are created and existing ones updated automatically (matched by MRN + eye) — no retyping."
      />
      <ScheduleUpload />
      <details className="mt-6 text-sm text-slate-500">
        <summary className="cursor-pointer font-medium">Expected columns</summary>
        <p className="mt-2 font-mono text-xs leading-relaxed">{COLUMNS.join(" · ")}</p>
      </details>
    </>
  );
}
