/**
 * Seed: SYNTHETIC data only. Every name, DOB, phone and fax number below is
 * invented. All dates are relative to "today" so the demo is always current —
 * re-run `npm run db:reset` on demo day.
 */
import { PrismaClient } from "@prisma/client";
import { addDays, today } from "../lib/dates";
import { syncChecklist, isPatientScoped, ruleFor } from "../lib/rules";
import { generateDrafts } from "../lib/drafts";
import { heuristicMatch } from "../lib/matching";
import { specKey } from "../lib/inventory";
import { sampleCsv } from "../lib/schedule";
import fs from "node:fs";

const db = new PrismaClient();
const T = today();
const NOW = new Date();
const daysAgo = (n: number, hour = 10) => {
  const d = new Date(NOW);
  d.setDate(d.getDate() - n);
  d.setHours(hour, (n * 17) % 60, 0, 0);
  return d;
};

// Deterministic RNG so the demo looks the same every reset.
let seed = 42;
const rng = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
const pick = <T,>(a: T[]) => a[Math.floor(rng() * a.length)];

const STAFF = [
  { name: "Rosa Martinez", role: "Surgery Coordinator" },
  { name: "Jamal Carter", role: "Front Desk" },
  { name: "Priya Shah", role: "Front Desk" },
];
const COORD = STAFF[0].name;

const PCPS = [
  { name: "Dr. Alan Benson", fax: "(555) 201-4410" },
  { name: "Dr. Grace Liu", fax: "(555) 201-7732" },
  { name: "Dr. Miguel Ortega", fax: "(555) 202-1188" },
  { name: "Dr. Susan Hart", fax: "(555) 203-9054" },
  { name: "Dr. Kwame Mensah", fax: "(555) 204-3321" },
  { name: "Dr. Rachel Stein", fax: "(555) 205-6670" },
  { name: "Lakeview Family Medicine", fax: "(555) 206-2219" },
];

type Profile = "ready" | "normal" | "fresh";
type Scenario = {
  first: string; last: string; dob: string; lang: "en" | "es";
  surgeon: string; payer: string; lens: "monofocal" | "toric" | "premium";
  eye: "OD" | "OS"; d: number; gap: number | null; profile: Profile;
  anticoag?: boolean; ride?: "CONFIRMED" | "UNKNOWN" | "NONE";
  pcp?: number;
  /** checklist overrides for the FIRST eye (patient-scoped keys apply to both). value: status or [status, startedDaysAgo] */
  o?: Record<string, "DONE" | "OPEN" | ["IN_PROGRESS", number]>;
};

const S: Scenario[] = [
  // ---- tomorrow ----
  { first: "Dorothy", last: "Whitfield", dob: "1948-03-14", lang: "en", surgeon: "dr-okafor", payer: "medicare", lens: "monofocal", eye: "OD", d: 1, gap: 14, profile: "ready", pcp: 0 },
  { first: "Gerald", last: "Kim", dob: "1952-09-02", lang: "en", surgeon: "dr-lindqvist", payer: "humana-ma", lens: "monofocal", eye: "OS", d: 1, gap: 7, profile: "ready", pcp: 1 },
  { first: "Patricia", last: "Nwosu", dob: "1955-11-21", lang: "en", surgeon: "dr-ramos", payer: "aetna-ma", lens: "toric", eye: "OD", d: 1, gap: 14, profile: "ready", pcp: 4, o: { lens_in_inventory: "OPEN" } },
  { first: "Luis", last: "Herrera", dob: "1950-06-30", lang: "es", surgeon: "dr-okafor", payer: "medicare", lens: "monofocal", eye: "OS", d: 1, gap: 21, profile: "ready", ride: "UNKNOWN", pcp: 2, o: { ride_home: "OPEN", arrival_reminder: "OPEN" } },
  // ---- in 2 days ----
  { first: "Frank", last: "Delgado", dob: "1958-01-17", lang: "en", surgeon: "dr-lindqvist", payer: "bcbs-ppo", lens: "premium", eye: "OD", d: 2, gap: 7, profile: "ready", pcp: 3, o: { payment_collected: "OPEN", arrival_reminder: "OPEN" } },
  { first: "Evelyn", last: "Brooks", dob: "1944-12-05", lang: "en", surgeon: "dr-ramos", payer: "medicare", lens: "monofocal", eye: "OS", d: 2, gap: null, profile: "ready", pcp: 5 },
  { first: "Harold", last: "Jensen", dob: "1949-04-11", lang: "en", surgeon: "dr-okafor", payer: "humana-ma", lens: "monofocal", eye: "OD", d: 2, gap: 14, profile: "ready", ride: "NONE", pcp: 0, o: { ride_home: "OPEN" } },
  // ---- this week ----
  { first: "Carmen", last: "Vega", dob: "1956-08-19", lang: "es", surgeon: "dr-lindqvist", payer: "aetna-ma", lens: "monofocal", eye: "OD", d: 3, gap: 14, profile: "normal", pcp: 2 },
  { first: "Walter", last: "Pruitt", dob: "1946-02-27", lang: "en", surgeon: "dr-ramos", payer: "medicare", lens: "toric", eye: "OS", d: 4, gap: 7, profile: "normal", anticoag: true, pcp: 6, o: { pcp_clearance: "DONE", hp_on_file: "DONE" } },
  { first: "Joan", last: "McAllister", dob: "1951-07-08", lang: "en", surgeon: "dr-okafor", payer: "medicare", lens: "premium", eye: "OD", d: 5, gap: 14, profile: "normal", pcp: 3, o: { pcp_clearance: "DONE", hp_on_file: "DONE", okafor_oct: "DONE" } },
  { first: "Raymond", last: "Osei", dob: "1953-10-23", lang: "en", surgeon: "dr-lindqvist", payer: "humana-ma", lens: "monofocal", eye: "OS", d: 5, gap: 7, profile: "normal", pcp: 4, o: { prior_auth: ["IN_PROGRESS", 4], pcp_clearance: "DONE", hp_on_file: "DONE" } },
  { first: "María", last: "Rodríguez", dob: "1957-05-12", lang: "es", surgeon: "dr-ramos", payer: "aetna-ma", lens: "monofocal", eye: "OD", d: 6, gap: 14, profile: "normal", pcp: 2, o: { pcp_clearance: ["IN_PROGRESS", 9], hp_on_file: "OPEN", prior_auth: "DONE" } },
  // ---- next week ----
  { first: "Shirley", last: "Tanaka", dob: "1947-09-29", lang: "en", surgeon: "dr-okafor", payer: "bcbs-ppo", lens: "monofocal", eye: "OS", d: 7, gap: 14, profile: "normal", anticoag: true, pcp: 1 },
  { first: "Kenneth", last: "Abernathy", dob: "1945-03-03", lang: "en", surgeon: "dr-lindqvist", payer: "medicare", lens: "toric", eye: "OD", d: 8, gap: 7, profile: "normal", pcp: 5, o: { pcp_clearance: "DONE", hp_on_file: "OPEN" } },
  { first: "Beatrice", last: "Fontaine", dob: "1954-12-15", lang: "en", surgeon: "dr-ramos", payer: "humana-ma", lens: "premium", eye: "OS", d: 8, gap: 14, profile: "normal", pcp: 3, o: { prior_auth: ["IN_PROGRESS", 6], pcp_clearance: "DONE" } },
  { first: "Thomas", last: "Greer", dob: "1950-01-09", lang: "en", surgeon: "dr-okafor", payer: "medicare", lens: "monofocal", eye: "OD", d: 9, gap: 10, profile: "normal", pcp: 0, o: { pcp_clearance: ["IN_PROGRESS", 6], hp_on_file: "OPEN" } },
  { first: "Ana", last: "Morales", dob: "1959-04-25", lang: "es", surgeon: "dr-lindqvist", payer: "medicare", lens: "monofocal", eye: "OS", d: 10, gap: 14, profile: "normal", pcp: 6 },
  { first: "Douglas", last: "Finch", dob: "1952-06-18", lang: "en", surgeon: "dr-ramos", payer: "aetna-ma", lens: "monofocal", eye: "OD", d: 11, gap: 7, profile: "normal", pcp: 1, o: { pcp_clearance: ["IN_PROGRESS", 4], prior_auth: "DONE" } },
  { first: "Lorraine", last: "Bishop", dob: "1948-08-07", lang: "en", surgeon: "dr-okafor", payer: "humana-ma", lens: "toric", eye: "OS", d: 12, gap: 14, profile: "normal", pcp: 4, o: { prior_auth: "DONE", lens_in_inventory: "OPEN" } },
  { first: "Víctor", last: "Salazar", dob: "1955-02-14", lang: "es", surgeon: "dr-ramos", payer: "bcbs-ppo", lens: "monofocal", eye: "OD", d: 13, gap: 14, profile: "normal", pcp: 2 },
  // ---- weeks 2–3 ----
  { first: "Irene", last: "Coleman", dob: "1951-11-30", lang: "en", surgeon: "dr-lindqvist", payer: "medicare", lens: "premium", eye: "OD", d: 14, gap: 7, profile: "normal", pcp: 6, o: { lens_in_inventory: "OPEN" } },
  { first: "Samuel", last: "Achebe", dob: "1949-07-22", lang: "en", surgeon: "dr-okafor", payer: "aetna-ma", lens: "monofocal", eye: "OS", d: 15, gap: 14, profile: "fresh", pcp: 4, o: { pcp_clearance: ["IN_PROGRESS", 7], biometry: "DONE" } },
  { first: "Nancy", last: "Pulaski", dob: "1957-03-16", lang: "en", surgeon: "dr-ramos", payer: "medicare", lens: "monofocal", eye: "OD", d: 17, gap: 14, profile: "fresh", pcp: 5 },
  { first: "George", last: "Whitaker", dob: "1946-10-04", lang: "en", surgeon: "dr-lindqvist", payer: "humana-ma", lens: "toric", eye: "OS", d: 19, gap: 7, profile: "fresh", pcp: 0 },
  { first: "Helen", last: "Park", dob: "1953-05-27", lang: "en", surgeon: "dr-okafor", payer: "medicare", lens: "monofocal", eye: "OD", d: 20, gap: null, profile: "fresh", pcp: 1 },
];

const ARRIVALS = ["06:30", "07:00", "07:30", "08:00", "08:30", "09:00", "09:30", "10:00"];
const LENS_MODEL = { monofocal: "ClearView M1", toric: "ClearView Toric", premium: "Horizon EDOF" } as const;
const powers = () => (17 + Math.floor(rng() * 14) * 0.5).toFixed(1).replace(/^/, "+");

function statusFor(key: string, days: number, profile: Profile, ride: string): "DONE" | "OPEN" | ["IN_PROGRESS", number] {
  if (profile === "ready") return key === "ride_home" ? (ride === "CONFIRMED" ? "DONE" : "OPEN") : "DONE";
  if (key === "ride_home") return ride === "CONFIRMED" ? "DONE" : "OPEN";
  if (profile === "fresh") return "OPEN";
  const due = ruleFor(key)?.dueDaysBefore ?? 10;
  if (key === "drops_sent") return days <= 5 && rng() < 0.6 ? "DONE" : "OPEN";
  if (key === "arrival_reminder") return "OPEN";
  if (key === "lens_in_inventory") return days <= 12 && rng() < 0.75 ? "DONE" : "OPEN";
  const p = days <= due ? 0.85 : days <= due + 7 ? 0.6 : 0.3;
  if (rng() < p) return "DONE";
  if (key === "pcp_clearance") return ["IN_PROGRESS", 2];
  if (key === "prior_auth") return ["IN_PROGRESS", 2];
  return "OPEN";
}

const PROTOCOL = {
  "dr-okafor": {
    pre: "Ofloxacin: 1 drop in the surgery eye 4 times a day, starting 3 days before surgery.",
    preEs: "Ofloxacino: 1 gota en el ojo a operar 4 veces al día, empezando 3 días antes de la cirugía.",
    post: "Prednisolone acetate: 1 drop 4 times a day for 1 week, then follow the printed taper sheet. Ofloxacin: 1 drop 4 times a day for 1 week.",
    postEs: "Acetato de prednisolona: 1 gota 4 veces al día por 1 semana, luego siga la hoja impresa para ir bajando la dosis. Ofloxacino: 1 gota 4 veces al día por 1 semana.",
    req: ["PCP clearance and H&P within 30 days", "Macular OCT reviewed before any case", "Anticoagulants: per prescribing physician; do not stop without their written instructions"],
  },
  "dr-lindqvist": {
    pre: "No drops needed before surgery.",
    preEs: "No necesita gotas antes de la cirugía.",
    post: "Combination drop (pred/moxi/bromfenac): 1 drop 2 times a day for 4 weeks. Shake well.",
    postEs: "Gota combinada (pred/moxi/bromfenac): 1 gota 2 veces al día por 4 semanas. Agite bien.",
    req: ["PCP clearance and H&P within 30 days", "Toric cases: corneal topography and axis plan in chart 5 days prior"],
  },
  "dr-ramos": {
    pre: "Moxifloxacin: 1 drop 3 times a day starting 2 days before surgery. Ketorolac: 1 drop 3 times a day starting 1 day before surgery.",
    preEs: "Moxifloxacino: 1 gota 3 veces al día empezando 2 días antes de la cirugía. Ketorolaco: 1 gota 3 veces al día empezando 1 día antes.",
    post: "Moxifloxacin: 3 times a day for 1 week. Difluprednate: 2 times a day for 2 weeks, then once a day for 2 weeks.",
    postEs: "Moxifloxacino: 3 veces al día por 1 semana. Difluprednato: 2 veces al día por 2 semanas, luego 1 vez al día por 2 semanas.",
    req: ["PCP clearance and H&P within 30 days", "Patients 70+: EKG within 6 months", "Premium lenses: counseling visit documented"],
  },
} as const;

async function main() {
  console.log("Resetting demo data…");
  await db.$transaction([
    db.activityLog.deleteMany(), db.callNote.deleteMany(), db.message.deleteMany(), db.inboundDocument.deleteMany(),
    db.checklistItem.deleteMany(), db.surgeryCase.deleteMany(), db.patient.deleteMany(), db.lensInventory.deleteMany(),
    db.lensType.deleteMany(), db.payer.deleteMany(), db.surgeon.deleteMany(), db.staffMember.deleteMany(), db.practice.deleteMany(),
  ]);

  const practice = await db.practice.create({
    data: { name: "Brightwater Eye Associates", phone: "(555) 010-2000", fax: "(555) 010-2001", address: "100 Demo Way, Suite 2, Springfield" },
  });
  for (const s of STAFF) await db.staffMember.create({ data: { ...s, practiceId: practice.id } });

  const surgeons: Record<string, string> = {};
  for (const [key, name] of [["dr-okafor", "Dr. Adaeze Okafor"], ["dr-lindqvist", "Dr. Erik Lindqvist"], ["dr-ramos", "Dr. Sofia Ramos"]] as const) {
    const p = PROTOCOL[key];
    const s = await db.surgeon.create({
      data: { key, name, practiceId: practice.id, preOpDrops: p.pre, preOpDropsEs: p.preEs, postOpDrops: p.post, postOpDropsEs: p.postEs, preOpRequirements: JSON.stringify(p.req) },
    });
    surgeons[key] = s.id;
  }

  const payers: Record<string, string> = {};
  for (const p of [
    { key: "medicare", name: "Traditional Medicare", requiresPriorAuth: false, priorAuthRules: "No prior authorization for cataract surgery. Premium/toric lens upgrade requires a signed ABN-style financial waiver; patient pays the difference.", priorAuthFax: null },
    { key: "humana-ma", name: "Humana Medicare Advantage", requiresPriorAuth: true, priorAuthRules: "Prior auth required for all cataract surgery (each eye). Submit 14+ days before. Decision typically within 7 business days.", priorAuthFax: "(555) 300-4100" },
    { key: "aetna-ma", name: "Aetna Medicare Advantage", requiresPriorAuth: true, priorAuthRules: "Prior auth required. One authorization can cover both eyes if both dates are listed. Decision within 5 business days.", priorAuthFax: "(555) 300-5200" },
    { key: "bcbs-ppo", name: "Blue Cross PPO (commercial)", requiresPriorAuth: false, priorAuthRules: "No prior auth for standard cataract surgery. Verify benefits; premium lens is out of pocket.", priorAuthFax: null },
  ]) payers[p.key] = (await db.payer.create({ data: p })).id;

  const lensTypes: Record<string, string> = {};
  for (const l of [
    { key: "monofocal", name: "Standard monofocal", category: "MONOFOCAL", oopPrice: 0, needsWaiver: false, needsPayment: false },
    { key: "toric", name: "Toric (astigmatism-correcting)", category: "TORIC", oopPrice: 1450, needsWaiver: true, needsPayment: true },
    { key: "premium", name: "Multifocal / EDOF (premium)", category: "PREMIUM", oopPrice: 2900, needsWaiver: true, needsPayment: true },
  ]) lensTypes[l.key] = (await db.lensType.create({ data: l })).id;

  const caseSpecs: { caseId: string; model: string; power: string; cyl: string | null; date: Date; lensDone: boolean }[] = [];
  const special: Record<string, string> = {};
  let n = 0;

  for (const s of S) {
    n++;
    const pcp = PCPS[s.pcp ?? n % PCPS.length];
    const ride = s.ride ?? (s.profile === "ready" || (s.profile === "normal" && s.d <= 6) ? "CONFIRMED" : "UNKNOWN");
    const patient = await db.patient.create({
      data: {
        mrn: `DEMO-${String(10400 + n * 7)}`,
        firstName: s.first, lastName: s.last, dob: s.dob,
        phone: `(555) 01${String(n).padStart(2, "0")}-${String(3000 + n * 37).slice(-4)}`,
        preferredLanguage: s.lang, pcpName: pcp.name, pcpFax: pcp.fax,
        payerId: payers[s.payer], surgeonId: surgeons[s.surgeon],
        onAnticoagulant: !!s.anticoag,
        rideHomeStatus: ride,
        rideHomeName: ride === "CONFIRMED" ? pick(["daughter", "son", "spouse", "neighbor", "friend"]) : null,
      },
    });
    special[`${s.first} ${s.last}`] = patient.id;

    const eyes: { eye: string; d: number }[] = [{ eye: s.eye, d: s.d }];
    if (s.gap) eyes.push({ eye: s.eye === "OD" ? "OS" : "OD", d: s.d + s.gap });
    const caseIds: string[] = [];
    for (const [i, e] of eyes.entries()) {
      const power = powers();
      const cyl = s.lens === "toric" ? pick(["T2", "T3", "T4", "T5"]) : null;
      const c = await db.surgeryCase.create({
        data: {
          patientId: patient.id, eye: e.eye, surgeryDate: addDays(T, e.d), arrivalTime: ARRIVALS[(n + i * 3) % ARRIVALS.length],
          lensTypeId: lensTypes[s.lens], lensModel: LENS_MODEL[s.lens], lensPower: power, lensCyl: cyl,
        },
      });
      await syncChecklist(db, c.id);
      caseIds.push(c.id);
    }

    // Set checklist statuses. First eye drives patient-scoped items.
    const patientScoped: Record<string, Awaited<ReturnType<typeof statusFor>>> = {};
    for (const [i, caseId] of caseIds.entries()) {
      const d = eyes[i].d;
      const items = await db.checklistItem.findMany({ where: { caseId } });
      for (const it of items) {
        let st: Awaited<ReturnType<typeof statusFor>>;
        if (isPatientScoped(it.key) && i > 0 && patientScoped[it.key] !== undefined) st = patientScoped[it.key];
        else if (i === 0 && s.o?.[it.key] !== undefined) st = s.o[it.key];
        else st = statusFor(it.key, d, i === 0 ? s.profile : s.profile === "ready" ? "normal" : s.profile, ride);
        if (i === 0 && isPatientScoped(it.key)) patientScoped[it.key] = st;
        // Second eye: patient comms aren't sent until close to that date.
        if (i > 0 && ["drops_sent", "arrival_reminder"].includes(it.key) && d > 5) st = "OPEN";

        const who = pick(STAFF).name;
        if (st === "DONE") {
          const when = daysAgo(Math.max(1, Math.floor(rng() * 12)), 9 + Math.floor(rng() * 7));
          await db.checklistItem.update({ where: { id: it.id }, data: { status: "DONE", completedAt: when, completedBy: who } });
          await db.activityLog.create({ data: { patientId: patient.id, caseId, actor: who, action: "checklist.done", detail: `Marked done: ${it.label}`, createdAt: when } });
        } else if (Array.isArray(st)) {
          const started = daysAgo(st[1], 9);
          await db.checklistItem.update({ where: { id: it.id }, data: { status: "IN_PROGRESS", startedAt: started } });
          if (i === 0 || !isPatientScoped(it.key)) {
            if (it.key === "pcp_clearance") {
              await db.message.create({ data: { patientId: patient.id, caseId, kind: "CLEARANCE_REQUEST", channel: "FAX", recipient: pcp.fax, recipientName: pcp.name, subject: `Pre-op medical clearance request — ${s.first} ${s.last}`, body: "(sent — see EHR document log)", status: "SENT", approvedBy: COORD, sentAt: started, createdAt: started } });
              await db.activityLog.create({ data: { patientId: patient.id, caseId, actor: COORD, action: "message.sent", detail: `Faxed clearance request to ${pcp.name}`, createdAt: started } });
              if (st[1] >= 6) {
                const fu = daysAgo(st[1] - 3, 11);
                await db.message.create({ data: { patientId: patient.id, caseId, kind: "FOLLOWUP_D3", channel: "FAX", recipient: pcp.fax, recipientName: pcp.name, subject: `Follow-up: clearance for ${s.first} ${s.last}`, body: "(sent — see EHR document log)", status: "SENT", approvedBy: COORD, sentAt: fu, createdAt: fu } });
                await db.activityLog.create({ data: { patientId: patient.id, caseId, actor: COORD, action: "message.sent", detail: `Faxed day-3 follow-up to ${pcp.name}`, createdAt: fu } });
              }
            }
            if (it.key === "prior_auth") {
              await db.message.create({ data: { patientId: patient.id, caseId, kind: "PRIOR_AUTH", channel: "FAX", recipient: "(payer)", recipientName: s.payer, subject: `Prior authorization request — ${s.first} ${s.last}`, body: "(sent — see EHR document log)", status: "SENT", approvedBy: COORD, sentAt: started, createdAt: started } });
              await db.activityLog.create({ data: { patientId: patient.id, caseId, actor: COORD, action: "message.sent", detail: `Faxed prior-auth packet to payer`, createdAt: started } });
            }
          }
        }
      }
      const lensItem = await db.checklistItem.findUnique({ where: { caseId_key: { caseId, key: "lens_in_inventory" } } });
      const c = await db.surgeryCase.findUniqueOrThrow({ where: { id: caseId } });
      caseSpecs.push({ caseId, model: c.lensModel, power: c.lensPower, cyl: c.lensCyl, date: c.surgeryDate, lensDone: lensItem?.status === "DONE" });
    }
    await db.activityLog.create({ data: { patientId: patient.id, caseId: caseIds[0], actor: "System", action: "case.created", detail: "Case created from EHR schedule import", createdAt: daysAgo(s.d + 10, 8) } });
  }

  // ---- Lens inventory: cover most needs, with deliberate gaps ----
  const patricia = await db.surgeryCase.findFirstOrThrow({ where: { patientId: special["Patricia Nwosu"] }, orderBy: { surgeryDate: "asc" } });
  const lorraine = await db.surgeryCase.findFirstOrThrow({ where: { patientId: special["Lorraine Bishop"] }, orderBy: { surgeryDate: "asc" } });
  const irene = await db.surgeryCase.findFirstOrThrow({ where: { patientId: special["Irene Coleman"] }, orderBy: { surgeryDate: "asc" } });
  const gap = { notStocked: specKey(patricia.lensModel, patricia.lensPower, patricia.lensCyl), backordered: specKey(lorraine.lensModel, lorraine.lensPower, lorraine.lensCyl), onOrder: specKey(irene.lensModel, irene.lensPower, irene.lensCyl) };

  const need = new Map<string, { model: string; power: string; cyl: string | null; type: string; count: number; within14: number }>();
  for (const cs of caseSpecs) {
    const k = specKey(cs.model, cs.power, cs.cyl);
    const e = need.get(k) ?? { model: cs.model, power: cs.power, cyl: cs.cyl, type: cs.model === LENS_MODEL.toric ? "toric" : cs.model === LENS_MODEL.premium ? "premium" : "monofocal", count: 0, within14: 0 };
    e.count++;
    need.set(k, e);
  }
  // Monofocal shelf stock, common powers
  for (let p = 18; p <= 24; p += 0.5) {
    const power = "+" + p.toFixed(1);
    const k = specKey(LENS_MODEL.monofocal, power, null);
    if (!need.has(k)) need.set(k, { model: LENS_MODEL.monofocal, power, cyl: null, type: "monofocal", count: 0, within14: 0 });
  }
  let shortMono = 0;
  for (const [k, e] of need) {
    let qtyOnHand = e.count + (e.type === "monofocal" ? (rng() < 0.6 ? 2 : 1) : 0);
    let qtyOnOrder = 0;
    let backordered = false;
    if (k === gap.notStocked) continue; // not stocked at all
    if (k === gap.backordered) { qtyOnHand = 0; backordered = true; }
    if (k === gap.onOrder) { qtyOnHand = 0; qtyOnOrder = 1; }
    // A couple of second-eye monofocal powers run short to populate the order list
    if (e.type === "monofocal" && e.count > 0 && shortMono < 2 && rng() < 0.25) { qtyOnHand = Math.max(0, e.count - 1); shortMono++; }
    await db.lensInventory.create({ data: { lensTypeId: lensTypes[e.type], model: e.model, power: e.power, cyl: e.cyl, qtyOnHand, qtyOnOrder, backordered } });
  }
  // Ensure "lens confirmed" isn't DONE for a lens we don't have.
  for (const k of [gap.notStocked, gap.backordered, gap.onOrder]) {
    const ids = caseSpecs.filter((c) => specKey(c.model, c.power, c.cyl) === k).map((c) => c.caseId);
    await db.checklistItem.updateMany({ where: { caseId: { in: ids }, key: "lens_in_inventory" }, data: { status: "OPEN", completedAt: null, completedBy: null } });
  }

  // ---- Call note ----
  await db.callNote.create({
    data: {
      patientId: special["Thomas Greer"], author: COORD, createdAt: daysAgo(1, 15),
      raw: "called dr benson office, talked to kim at front desk. they said they never got our fax?? re-sent it while on phone, kim says she'll put it on dr's desk today. call back thurs if nothing.",
      summary: "Called PCP office (Dr. Benson); they had not received clearance request. Re-faxed during call; follow up Thursday if not received.",
    },
  });
  await db.activityLog.create({ data: { patientId: special["Thomas Greer"], actor: COORD, action: "call.logged", detail: "Call note: PCP office had not received request; re-faxed", createdAt: daysAgo(1, 15) } });

  // ---- Inbound faxes ----
  const fmt = (iso: string) => { const [y, m, d] = iso.split("-"); return `${m}/${d}/${y}`; };
  const byName = (n: string) => S.find((s) => `${s.first} ${s.last}` === n)!;
  const docs = [
    { fromName: "Dr. Miguel Ortega", fromFax: "(555) 202-1188", pages: 2, hour: 7,
      text: `MIGUEL ORTEGA, MD — INTERNAL MEDICINE\nPRE-OPERATIVE MEDICAL CLEARANCE\n\nPatient: María Rodríguez    DOB: ${fmt(byName("María Rodríguez").dob)}\nProcedure: Cataract extraction w/ IOL, right eye\n\nThe above patient was evaluated in clinic and is medically cleared for the planned procedure under monitored anesthesia care.\nHistory & physical to follow under separate cover.\n\nSigned: M. Ortega, MD` },
    { fromName: "Humana Utilization Management", fromFax: "(555) 300-4100", pages: 1, hour: 8,
      text: `HUMANA MEDICARE ADVANTAGE — NOTICE OF PRIOR AUTHORIZATION DECISION\n\nMember: OSEI, RAYMOND\nDate of birth: ${fmt(byName("Raymond Osei").dob)}\nService: 66984 Cataract removal with IOL insertion\nDecision: APPROVED\nAuthorization #: HUM-DEMO-88213\nValid for dates of service within 90 days of this notice.` },
    { fromName: "Dr. Susan Hart", fromFax: "(555) 203-9054", pages: 4, hour: 8,
      text: `SUSAN HART, MD — FAMILY PRACTICE\nHISTORY AND PHYSICAL EXAMINATION\n\nName: Kenneth Abernathy\nDOB: ${fmt(byName("Kenneth Abernathy").dob)}\nDate of exam: ${fmt(new Date(NOW.getTime() - 3 * 864e5).toISOString().slice(0, 10))}\n\nH&P completed for upcoming cataract surgery. Full exam documented in attached pages.` },
    { fromName: "Humana Utilization Management", fromFax: "(555) 300-4100", pages: 2, hour: 9,
      text: `HUMANA MEDICARE ADVANTAGE — NOTICE OF DENIAL OF MEDICAL COVERAGE\n\nMember: Beatrice Fontaine\nDOB: ${fmt(byName("Beatrice Fontaine").dob)}\nRequested: Cataract surgery with IOL, left eye\nDecision: DENIED — documentation of visual impairment affecting activities of daily living not included.\nYou may submit additional documentation or request reconsideration within 60 days.` },
    { fromName: "Dr. Grace Liu", fromFax: "(555) 201-7732", pages: 1, hour: 10,
      text: `GRACE LIU, MD\nMEDICAL CLEARANCE FOR SURGERY\n\nRe: Douglas Fintch, DOB ${fmt(byName("Douglas Finch").dob)}\nPatient is medically stable and cleared for cataract surgery. EKG on file is unremarkable.\n\n— G. Liu, MD` },
    { fromName: "Riverside Internal Medicine", fromFax: "(555) 288-1900", pages: 1, hour: 11,
      text: `RIVERSIDE INTERNAL MEDICINE\nSURGICAL CLEARANCE\n\nPatient: Harold Pemberton    DOB: 02/19/1947\nCleared for: cataract surgery, left eye\n\nPlease contact our office with any questions.` },
    { fromName: "Main Street Pharmacy", fromFax: "(555) 410-7788", pages: 1, hour: 11,
      text: `MAIN STREET PHARMACY — REFILL AUTHORIZATION REQUEST\n\nPatient: Walter Pruitt   DOB ${fmt(byName("Walter Pruitt").dob)}\nMedication: artificial tears PF\nPlease authorize refill or advise.` },
    { fromName: "Heart & Vascular Group", fromFax: "(555) 207-3300", pages: 1, hour: 12,
      text: `HEART & VASCULAR GROUP\n\nRe: Shirley Tanaka, DOB ${fmt(byName("Shirley Tanaka").dob)}\nRegarding anticoagulation for upcoming eye procedure: see attached letter from cardiology for instructions. Please coordinate with the patient.` },
  ];
  const candidates = await db.patient.findMany({ select: { id: true, firstName: true, lastName: true, dob: true, pcpName: true } });
  for (const d of docs) {
    const m = heuristicMatch(d.text, candidates);
    const received = new Date(NOW);
    received.setHours(d.hour, 12, 0, 0);
    if (received > NOW) received.setDate(received.getDate() - 1);
    await db.inboundDocument.create({
      data: {
        receivedAt: received, fromFax: d.fromFax, fromName: d.fromName, pages: d.pages, text: d.text,
        docType: m.docType, suggestedPatientId: m.patientId, suggestedItemKey: m.itemKey, confidence: m.confidence,
        matchReason: m.reason, matchedBy: m.matchedBy, status: m.patientId ? "NEW" : "NEEDS_REVIEW",
      },
    });
  }

  const drafts = await generateDrafts(db, COORD);
  fs.mkdirSync("data", { recursive: true });
  fs.writeFileSync("data/sample-schedule.csv", sampleCsv());
  const counts = await Promise.all([db.patient.count(), db.surgeryCase.count(), db.checklistItem.count(), db.inboundDocument.count(), db.lensInventory.count(), db.message.count({ where: { status: "DRAFT" } })]);
  console.log(`Seeded: ${counts[0]} patients, ${counts[1]} cases, ${counts[2]} checklist items, ${counts[3]} faxes, ${counts[4]} inventory lines, ${drafts} drafts (${counts[5]} total drafts).`);
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => db.$disconnect());
