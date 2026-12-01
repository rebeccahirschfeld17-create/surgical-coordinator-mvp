import { db } from "@/lib/db";
import { aiEnabled } from "@/lib/ai";
import { fmtDay } from "@/lib/dates";
import { KIND_LABEL, type MessageKind } from "@/lib/templates";
import { PageHeader } from "@/components/ui";
import { ApprovalsQueue, type DraftView } from "@/components/approvals";

const ORDER: MessageKind[] = ["PATIENT_REMINDER", "DROP_INSTRUCTIONS", "FOLLOWUP_D7", "FOLLOWUP_D3", "CLEARANCE_REQUEST", "PRIOR_AUTH"];

export default async function Approvals() {
  const msgs = await db.message.findMany({
    where: { status: "DRAFT" },
    include: { patient: true, case: true },
    orderBy: { createdAt: "asc" },
  });
  const drafts: DraftView[] = msgs
    .map((m) => ({
      id: m.id,
      kind: m.kind,
      kindLabel: KIND_LABEL[m.kind as MessageKind],
      channel: m.channel,
      language: m.language,
      recipient: m.recipient,
      recipientName: m.recipientName,
      subject: m.subject,
      body: m.body,
      generatedBy: m.generatedBy,
      patientId: m.patientId,
      patientName: `${m.patient.lastName}, ${m.patient.firstName}`,
      surgery: m.case ? `${fmtDay(m.case.surgeryDate)} (${m.case.eye})` : "—",
      createdAt: m.createdAt.toISOString(),
      _sort: m.case?.surgeryDate.getTime() ?? 0,
    }))
    .sort((a, b) => ORDER.indexOf(a.kind as MessageKind) - ORDER.indexOf(b.kind as MessageKind) || a._sort - b._sort);

  return (
    <>
      <PageHeader
        title="Approvals"
        subtitle="Everything the copilot drafted. Nothing goes to a patient, doctor's office, or insurer until you approve it. Sending is simulated in this demo and logged to the case."
      />
      <ApprovalsQueue drafts={drafts} aiOn={aiEnabled()} />
    </>
  );
}
