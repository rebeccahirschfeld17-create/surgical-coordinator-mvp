/**
 * Deterministic message templates. These are the offline fallback for every
 * AI drafting feature, and the starting point the AI is asked to improve on.
 * No clinical content is generated here: drop instructions are copied
 * verbatim from the surgeon's protocol as entered by the practice.
 */
import { fmtDay, fmtDayEs, fmtTime } from "./dates";

export type MessageKind =
  | "CLEARANCE_REQUEST"
  | "FOLLOWUP_D3"
  | "FOLLOWUP_D7"
  | "PRIOR_AUTH"
  | "DROP_INSTRUCTIONS"
  | "PATIENT_REMINDER";

export const KIND_LABEL: Record<MessageKind, string> = {
  CLEARANCE_REQUEST: "PCP clearance request",
  FOLLOWUP_D3: "Clearance follow-up (day 3)",
  FOLLOWUP_D7: "Clearance follow-up (day 7)",
  PRIOR_AUTH: "Prior-auth packet cover letter",
  DROP_INSTRUCTIONS: "Drop instructions (patient text)",
  PATIENT_REMINDER: "Arrival & fasting reminder (patient text)",
};

export type DraftContext = {
  practice: { name: string; phone: string; fax: string; address: string };
  staffName: string;
  patient: {
    firstName: string;
    lastName: string;
    dob: string;
    preferredLanguage: string;
    pcpName: string;
    pcpFax: string;
    phone: string;
  };
  surgeon: { name: string; preOpDrops: string; preOpDropsEs: string; postOpDrops: string; postOpDropsEs: string };
  payer: { name: string; priorAuthFax: string | null };
  cases: { eye: string; surgeryDate: Date; arrivalTime: string; lensName: string }[];
  daysSinceRequest?: number;
};

const EYE_EN: Record<string, string> = { OD: "right eye", OS: "left eye" };
const EYE_ES: Record<string, string> = { OD: "ojo derecho", OS: "ojo izquierdo" };

function caseLines(ctx: DraftContext) {
  return ctx.cases.map((c) => `  • ${EYE_EN[c.eye]} (${c.eye}) — ${fmtDay(c.surgeryDate, { year: "numeric" })}`).join("\n");
}

export function renderTemplate(kind: MessageKind, ctx: DraftContext): { subject: string; body: string } {
  const p = ctx.patient;
  const name = `${p.firstName} ${p.lastName}`;
  const first = ctx.cases[0];
  switch (kind) {
    case "CLEARANCE_REQUEST":
      return {
        subject: `Pre-op medical clearance request — ${name} (DOB ${p.dob})`,
        body: `To: ${p.pcpName}
Fax: ${p.pcpFax}
From: ${ctx.practice.name} — Surgery Coordination
Re: ${name}, DOB ${p.dob}

Our mutual patient is scheduled for cataract surgery with ${ctx.surgeon.name}:
${caseLines(ctx)}

Please fax the following at your earliest convenience:
  1. Pre-operative medical clearance
  2. History & physical dated within 30 days of surgery
  3. Current medication list (please note any anticoagulants)

Fax completed forms to ${ctx.practice.fax}. Questions: ${ctx.practice.phone}.

Thank you,
${ctx.staffName}
Surgery Coordinator, ${ctx.practice.name}`,
      };
    case "FOLLOWUP_D3":
    case "FOLLOWUP_D7": {
      const urgent = kind === "FOLLOWUP_D7";
      return {
        subject: `${urgent ? "SECOND FOLLOW-UP" : "Follow-up"}: clearance for ${name} (DOB ${p.dob})`,
        body: `To: ${p.pcpName}
Fax: ${p.pcpFax}
Re: ${name}, DOB ${p.dob}

We sent a request for pre-operative clearance ${ctx.daysSinceRequest ?? (urgent ? 7 : 3)} days ago and have not yet received it.
Surgery is scheduled for ${fmtDay(first.surgeryDate, { year: "numeric" })}.${urgent ? "\n\nWithout clearance on file, the surgery may need to be rescheduled. A call back to confirm the fax is on its way would be greatly appreciated." : ""}

Please fax clearance and H&P to ${ctx.practice.fax}, or call ${ctx.practice.phone}.

Thank you,
${ctx.staffName}
${ctx.practice.name}`,
      };
    }
    case "PRIOR_AUTH":
      return {
        subject: `Prior authorization request — ${name} — cataract surgery`,
        body: `To: ${ctx.payer.name} — Utilization Management
Fax: ${ctx.payer.priorAuthFax ?? "(see payer portal)"}
From: ${ctx.practice.name}

Member: ${name}
DOB: ${p.dob}
Rendering surgeon: ${ctx.surgeon.name}
Requested service: Cataract extraction with IOL implantation
${caseLines(ctx)}

Enclosed (attach from EHR before sending):
  [ ] Most recent office visit note documenting visual impairment
  [ ] Visual acuity / glare testing results
  [ ] Biometry report

Please direct questions to ${ctx.staffName} at ${ctx.practice.phone}.`,
      };
    case "DROP_INSTRUCTIONS":
      if (p.preferredLanguage === "es") {
        return {
          subject: "Instrucciones de gotas",
          body: `${ctx.practice.name}: Hola ${p.firstName}, estas son las instrucciones de gotas del ${ctx.surgeon.name} para su cirugía del ${fmtDayEs(first.surgeryDate)}:
ANTES: ${ctx.surgeon.preOpDropsEs}
DESPUÉS: ${ctx.surgeon.postOpDropsEs}
¿Preguntas? Llame al ${ctx.practice.phone}.`,
        };
      }
      return {
        subject: "Drop instructions",
        body: `${ctx.practice.name}: Hi ${p.firstName}, here are ${ctx.surgeon.name}'s eye-drop instructions for your surgery on ${fmtDay(first.surgeryDate)}:
BEFORE: ${ctx.surgeon.preOpDrops}
AFTER: ${ctx.surgeon.postOpDrops}
Questions? Call ${ctx.practice.phone}.`,
      };
    case "PATIENT_REMINDER":
      if (p.preferredLanguage === "es") {
        return {
          subject: "Recordatorio de cirugía",
          body: `${ctx.practice.name}: Hola ${p.firstName}, le recordamos su cirugía de catarata (${EYE_ES[first.eye]}) el ${fmtDayEs(first.surgeryDate)}. Llegue a las ${fmtTime(first.arrivalTime)}. No coma ni beba nada después de la medianoche. Debe traer a un adulto que lo lleve a casa. Responda SÍ para confirmar o llame al ${ctx.practice.phone}.`,
        };
      }
      return {
        subject: "Surgery reminder",
        body: `${ctx.practice.name}: Hi ${p.firstName}, a reminder about your cataract surgery (${EYE_EN[first.eye]}) on ${fmtDay(first.surgeryDate)}. Please arrive at ${fmtTime(first.arrivalTime)}. Nothing to eat or drink after midnight. An adult must drive you home. Reply YES to confirm or call ${ctx.practice.phone}.`,
      };
  }
}
