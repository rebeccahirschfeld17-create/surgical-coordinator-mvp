/**
 * Surgery-schedule CSV import, modeled on a typical EHR "surgery schedule"
 * report export. Creates/updates patients (by MRN) and cases (by MRN + eye),
 * regenerates checklists, and drafts any newly-needed messages.
 * Bad rows are reported and skipped — good rows still import.
 */
import { db } from "./db";
import { addDays, isoDay, parseDay, today } from "./dates";
import { syncChecklist } from "./rules";
import { generateDrafts } from "./drafts";

export const COLUMNS = [
  "Appt Date", "Arrival Time", "MRN", "Patient Last Name", "Patient First Name", "DOB", "Home Phone", "Preferred Language",
  "Surgeon", "Procedure", "Laterality", "Primary Insurance", "IOL Model", "IOL Power", "IOL Cyl", "IOL Category",
  "PCP Name", "PCP Fax", "Anticoagulant",
] as const;

type Row = Record<(typeof COLUMNS)[number], string>;

export type PreviewRow = {
  line: number;
  mrn: string;
  name: string;
  eye: string;
  date: string;
  action: "new patient" | "new case" | "update" | "no change" | "error";
  changes: string[];
  error?: string;
};
export type ImportPreview = { rows: PreviewRow[]; errors: string[]; parsed: (Row & { _line: number })[] };

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some((c) => c.trim())) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim())) rows.push(row);
  return rows;
}

const EYE: Record<string, string> = { od: "OD", right: "OD", "right eye": "OD", os: "OS", left: "OS", "left eye": "OS" };
const LENS: Record<string, string> = { monofocal: "monofocal", standard: "monofocal", toric: "toric", multifocal: "premium", edof: "premium", premium: "premium", trifocal: "premium" };

function normTime(s: string) {
  const m = s.trim().match(/^(\d{1,2}):(\d{2})\s*(am|pm)?$/i);
  if (!m) return null;
  let h = +m[1];
  if (m[3]?.toLowerCase() === "pm" && h < 12) h += 12;
  if (m[3]?.toLowerCase() === "am" && h === 12) h = 0;
  return `${String(h).padStart(2, "0")}:${m[2]}`;
}

export async function parseSchedule(text: string): Promise<ImportPreview> {
  const grid = parseCsv(text.trim());
  if (grid.length < 2) return { rows: [], errors: ["File has no data rows."], parsed: [] };
  const header = grid[0].map((h) => h.trim());
  const missing = COLUMNS.filter((c) => !header.includes(c));
  if (missing.length) return { rows: [], errors: [`Missing column(s): ${missing.join(", ")}. Expected the EHR surgery-schedule export format — see the sample.`], parsed: [] };

  const [surgeons, payers, lensTypes] = await Promise.all([db.surgeon.findMany(), db.payer.findMany(), db.lensType.findMany()]);
  const parsed = grid.slice(1).map((cells, i) => {
    const r = Object.fromEntries(header.map((h, j) => [h, (cells[j] ?? "").trim()])) as Row;
    return { ...r, _line: i + 2 };
  });
  const rows: PreviewRow[] = [];
  for (const r of parsed) {
    const base = { line: r._line, mrn: r.MRN, name: `${r["Patient Last Name"]}, ${r["Patient First Name"]}`, eye: EYE[r.Laterality.toLowerCase()] ?? r.Laterality, date: r["Appt Date"] };
    const problems: string[] = [];
    const date = parseDay(r["Appt Date"]);
    if (!date) problems.push(`bad date "${r["Appt Date"]}"`);
    if (!parseDay(r.DOB)) problems.push(`bad DOB "${r.DOB}"`);
    if (!r.MRN) problems.push("missing MRN");
    if (!EYE[r.Laterality.toLowerCase()]) problems.push(`unknown laterality "${r.Laterality}"`);
    if (!normTime(r["Arrival Time"])) problems.push(`bad arrival time "${r["Arrival Time"]}"`);
    const surgeon = surgeons.find((s) => r.Surgeon.toLowerCase().includes(s.name.split(" ").pop()!.toLowerCase()));
    if (!surgeon) problems.push(`unknown surgeon "${r.Surgeon}"`);
    const payer = payers.find((p) => p.name.toLowerCase().split(" ")[0] === r["Primary Insurance"].toLowerCase().split(" ")[0] || p.name.toLowerCase() === r["Primary Insurance"].toLowerCase());
    if (!payer) problems.push(`unknown insurance "${r["Primary Insurance"]}"`);
    const lensKey = LENS[r["IOL Category"].toLowerCase().split(/[\s/]/)[0]];
    if (!lensKey || !lensTypes.some((l) => l.key === lensKey)) problems.push(`unknown IOL category "${r["IOL Category"]}"`);
    if (problems.length) {
      rows.push({ ...base, action: "error", changes: [], error: problems.join("; ") });
      continue;
    }
    const patient = await db.patient.findUnique({ where: { mrn: r.MRN }, include: { cases: true } });
    if (!patient) {
      rows.push({ ...base, action: "new patient", changes: ["New patient + case"] });
      continue;
    }
    const c = patient.cases.find((x) => x.eye === base.eye);
    if (!c) {
      rows.push({ ...base, action: "new case", changes: [`New ${base.eye} case for existing patient`] });
      continue;
    }
    const changes: string[] = [];
    if (isoDay(c.surgeryDate) !== isoDay(date!)) changes.push(`date ${isoDay(c.surgeryDate)} → ${isoDay(date!)}`);
    if (c.arrivalTime !== normTime(r["Arrival Time"])) changes.push(`arrival ${c.arrivalTime} → ${normTime(r["Arrival Time"])}`);
    if (c.lensPower !== r["IOL Power"] || (c.lensCyl ?? "") !== r["IOL Cyl"] || c.lensModel !== r["IOL Model"]) changes.push(`IOL ${c.lensModel} ${c.lensPower} ${c.lensCyl ?? ""} → ${r["IOL Model"]} ${r["IOL Power"]} ${r["IOL Cyl"]}`.replace(/\s+/g, " "));
    if (patient.payerId !== payer!.id) changes.push(`insurance → ${payer!.name}`);
    if (patient.surgeonId !== surgeon!.id) changes.push(`surgeon → ${surgeon!.name}`);
    rows.push({ ...base, action: changes.length ? "update" : "no change", changes });
  }
  return { rows, errors: [], parsed };
}

export async function applySchedule(preview: ImportPreview, who: string) {
  const [surgeons, payers, lensTypes] = await Promise.all([db.surgeon.findMany(), db.payer.findMany(), db.lensType.findMany()]);
  let created = 0, updated = 0, skipped = 0;
  for (const r of preview.parsed) {
    const pr = preview.rows.find((x) => x.line === r._line)!;
    if (pr.action === "error" || pr.action === "no change") { if (pr.action === "error") skipped++; continue; }
    const surgeon = surgeons.find((s) => r.Surgeon.toLowerCase().includes(s.name.split(" ").pop()!.toLowerCase()))!;
    const payer = payers.find((p) => p.name.toLowerCase().split(" ")[0] === r["Primary Insurance"].toLowerCase().split(" ")[0] || p.name.toLowerCase() === r["Primary Insurance"].toLowerCase())!;
    const lensType = lensTypes.find((l) => l.key === LENS[r["IOL Category"].toLowerCase().split(/[\s/]/)[0]])!;
    const dob = isoDay(parseDay(r.DOB)!);
    const patientData = {
      firstName: r["Patient First Name"], lastName: r["Patient Last Name"], dob, phone: r["Home Phone"],
      preferredLanguage: /^(es|span)/i.test(r["Preferred Language"]) ? "es" : "en",
      pcpName: r["PCP Name"], pcpFax: r["PCP Fax"], payerId: payer.id, surgeonId: surgeon.id,
      onAnticoagulant: /^(y|yes|true|1)$/i.test(r.Anticoagulant),
    };
    const patient = await db.patient.upsert({ where: { mrn: r.MRN }, create: { mrn: r.MRN, ...patientData }, update: patientData });
    const eye = EYE[r.Laterality.toLowerCase()];
    const caseData = {
      surgeryDate: parseDay(r["Appt Date"])!, arrivalTime: normTime(r["Arrival Time"])!, lensTypeId: lensType.id,
      lensModel: r["IOL Model"], lensPower: r["IOL Power"], lensCyl: r["IOL Cyl"] || null, status: "SCHEDULED",
    };
    const existing = await db.surgeryCase.findUnique({ where: { patientId_eye: { patientId: patient.id, eye } } });
    const c = existing
      ? await db.surgeryCase.update({ where: { id: existing.id }, data: caseData })
      : await db.surgeryCase.create({ data: { patientId: patient.id, eye, ...caseData } });
    // Lens changed → the lens confirmation no longer holds.
    if (existing && (existing.lensPower !== caseData.lensPower || existing.lensModel !== caseData.lensModel || (existing.lensCyl ?? null) !== caseData.lensCyl)) {
      await db.checklistItem.updateMany({ where: { caseId: c.id, key: "lens_in_inventory" }, data: { status: "OPEN", completedAt: null, completedBy: null, note: "Re-opened: IOL changed in schedule import" } });
    }
    await syncChecklist(db, c.id);
    await db.activityLog.create({
      data: { patientId: patient.id, caseId: c.id, actor: who, action: existing ? "case.updated" : "case.created", detail: existing ? `Updated from schedule import: ${pr.changes.join("; ")}` : `${eye} case created from schedule import` },
    });
    if (existing) updated++;
    else created++;
  }
  const drafts = await generateDrafts(db, who);
  return { created, updated, skipped, drafts };
}

/** Sample export, dated relative to today so the demo never goes stale. */
export function sampleCsv() {
  const t = today();
  const d = (n: number) => { const x = addDays(t, n); return `${String(x.getUTCMonth() + 1).padStart(2, "0")}/${String(x.getUTCDate()).padStart(2, "0")}/${x.getUTCFullYear()}`; };
  const rows = [
    [d(18), "7:30 AM", "DEMO-20011", "Okonkwo", "Bernard", "04/12/1951", "(555) 0190-2231", "English", "Okafor, Adaeze MD", "Cataract w/ IOL", "Right", "Traditional Medicare", "ClearView M1", "+21.0", "", "Monofocal", "Dr. Grace Liu", "(555) 201-7732", "N"],
    [d(25), "8:00 AM", "DEMO-20011", "Okonkwo", "Bernard", "04/12/1951", "(555) 0190-2231", "English", "Okafor, Adaeze MD", "Cataract w/ IOL", "Left", "Traditional Medicare", "ClearView M1", "+21.5", "", "Monofocal", "Dr. Grace Liu", "(555) 201-7732", "N"],
    [d(16), "9:00 AM", "DEMO-20018", "Gutiérrez", "Rosa", "09/03/1955", "(555) 0191-4410", "Spanish", "Ramos, Sofia MD", "Cataract w/ IOL", "OS", "Humana Medicare Advantage", "ClearView Toric", "+19.5", "T3", "Toric", "Dr. Miguel Ortega", "(555) 202-1188", "Y"],
    [d(23), "7:00 AM", "DEMO-10575", "Park", "Helen", "05/27/1953", "(555) 0125-3925", "English", "Okafor, Adaeze MD", "Cataract w/ IOL", "OD", "Traditional Medicare", "ClearView M1", "+20.5", "", "Monofocal", "Dr. Grace Liu", "(555) 201-7732", "N"],
    [d(21), "6:30 AM", "DEMO-20025", "Lambert", "Owen", "13/45/1950", "(555) 0192-0011", "English", "Chen, Paul MD", "Cataract w/ IOL", "OD", "Aetna Medicare Advantage", "ClearView M1", "+22.0", "", "Monofocal", "Dr. Susan Hart", "(555) 203-9054", "N"],
  ];
  const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return [COLUMNS.join(","), ...rows.map((r) => r.map(esc).join(","))].join("\n") + "\n";
}
