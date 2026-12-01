import { aiEnabled } from "@/lib/ai";
import { handoffFacts, renderHandoff } from "@/lib/handoff";
import { actingAs } from "@/lib/staff";
import { PageHeader } from "@/components/ui";
import { HandoffPanel } from "@/components/tools";

export default async function Handoff() {
  const who = await actingAs();
  const text = renderHandoff(await handoffFacts(), who);
  return (
    <>
      <PageHeader title="End-of-day handoff" subtitle="An auto-generated summary of what's still open, for the next shift or tomorrow morning. Patients are referenced by initials." />
      <HandoffPanel initial={text} aiOn={aiEnabled()} />
    </>
  );
}
