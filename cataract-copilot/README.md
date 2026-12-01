# Surgery Coordinator Copilot — demo prototype

A layer that sits **on top of** a small ophthalmology practice's EHR (ModMed, NextGen, …) and takes the tedious coordination work off cataract surgery coordinators: chasing paperwork, tracking checklists, drafting messages, and writing admin notes. The EHR stays the system of record.

> **DEMO — synthetic data only.** Every patient, provider, phone, and fax number in this repo is invented. Nothing is sent anywhere; "sending" is simulated and logged.

## Quick start

```bash
npm install
cp .env.example .env          # optional: add ANTHROPIC_API_KEY to turn on AI drafting
npm run db:reset              # creates prisma/dev.db and seeds synthetic data
npm run dev                   # http://localhost:3000
```

Seed data is dated **relative to today**, so re-run `npm run db:reset` on demo day (it also undoes anything you clicked during a dry run).

Requires Node 20+. TypeScript is pinned to 6.x because Next 15 does not support the TypeScript 7 compiler.

### AI on or off
All AI goes through `lib/ai.ts`. With no `ANTHROPIC_API_KEY`, every feature uses deterministic templates/keyword search, so the demo always works offline. The sidebar shows which mode is active. Optional `ANTHROPIC_MODEL` overrides the default model (`claude-opus-5-5`).

| Feature | With AI | Without AI (fallback) |
|---|---|---|
| Outbound drafts (EN/ES) | “Polish with AI” rewrites the template draft, facts locked | Template text (`lib/templates.ts`) |
| Fax → patient matching | AI match from name/DOB/PCP list | Name + DOB + fuzzy-spelling heuristic |
| Call note → EHR line | One-line summary | Cleaned-up first 200 chars |
| Protocol Q&A | Answer restricted to retrieved excerpts, cited | Verbatim excerpts, cited |
| End-of-day handoff | Condensed rewrite of computed facts | Computed summary |

## Screens
1. **Today**: morning to-do: stalled items first, then clearances, prior auths, drafts to approve, lenses to confirm/order, other due items. Headline: % of cases fully ready 48h before surgery.
2. **Case board**: every upcoming eye case, readiness %, days out, status color; filter by surgeon / payer / lens / stalled.
3. **Case detail**: both eyes side by side, auto-generated checklists, ride-home control, call-note box (→ “Copy for EHR”), activity log, drafts, filed faxes, surgeon protocol.
4. **Document inbox**: faxes with “Clearance received for M.R. — mark done?” + Confirm / Reassign / Dismiss; unmatched faxes go to the review queue.
5. **Approvals**: all drafts (clearance requests, day-3/day-7 follow-ups, prior-auth cover letters, EN/ES patient texts). Edit, approve one, or batch approve.
6. **Night-before huddle**: next surgery day's cases, green/yellow/red with plain-language reasons. Print-friendly.
7. **Lens order list**: 7/14-day needs vs. inventory → draft order (copy) + “mark as ordered”.
8. **Protocol Q&A**: answers only from `protocols/*.md`, with citations; says so when the docs don't cover it.
9. **Schedule upload**: EHR surgery-schedule CSV → preview diff → create/update cases. “Load sample export” generates a sample dated relative to today (`/api/sample-schedule`).
10. **End-of-day handoff**: auto summary with Copy.

## Design principles, as implemented
- **Augment, never replace.** The app drafts and a human sends. Every outbound message is `DRAFT` until someone clicks Approve (`lib/actions.ts → sendOne`). Fax matches are suggestions until confirmed.
- **No clinical decisions.** No diagnosis, triage, IOL power or lens choice. Lens model/power are copied from the schedule export, and the app only checks stock. Drop instructions are the practice's own protocol text, copied verbatim (Spanish versions are entered by the practice, not machine-translated). The AI system prompt forbids clinical content.
- **Don't duplicate the EHR.** No scheduling, charting, billing, or e-signature. Notes and logs have “Copy for EHR” buttons; filed faxes remind staff to attach them in the EHR.
- **No double entry.** Cases come from schedule upload, completions come from fax confirmations and sent messages (e.g. sending the reminder text checks off “arrival reminder sent”). Manual “Mark done” is the fallback. Patient-level items (clearance, H&P, prior auth, ride) complete both eyes at once. Drafts made obsolete by a completed item are withdrawn automatically.

## Checklist rules engine
`config/checklist-rules.json` defines base items + lens add-ons + surgeon extras + payer extras, with conditions (`patient.onAnticoagulant`, `payer.requiresPriorAuth`, `patient.age70plus`). `lib/rules.ts` builds the checklist and `syncChecklist` reconciles it after schedule changes (items no longer required become N/A, never deleted).

Readiness (`lib/readiness.ts`): each item has `dueDaysBefore`. An open item is flagged once due, and severity escalates at the **10 / 5 / 2-day** tiers. Items being chased for ≥5 days with no result are **stalled**.

## File layout
```
app/                  Next.js App Router pages (one folder per screen) + /api/sample-schedule
components/           UI primitives and client components
config/checklist-rules.json
lib/
  ai.ts               single Anthropic wrapper (null on no key/failure → callers fall back)
  actions.ts          server actions for case/message/fax/lens changes (all write ActivityLog)
  actions-tools.ts    server actions for Q&A, schedule import, handoff
  rules.ts            checklist rules engine
  readiness.ts        readiness %, flags, stalled, status colors
  worklist.ts         Today / huddle / handoff derivations
  drafts.ts           which drafts are needed + generation
  templates.ts        EN/ES message templates
  matching.ts         fax classification + patient matching
  inventory.ts        lens allocation + order list
  schedule.ts         CSV import
  protocols.ts        document retrieval + grounded Q&A
  phi.ts / log.ts     PHI field registry + redacting logger
prisma/schema.prisma  data model (PHI fields marked `/// @phi`)
prisma/seed.ts        synthetic seed (25 patients, 48 eye cases, 8 faxes, inventory gaps)
protocols/*.md        practice documents for Q&A
```

## HIPAA readiness — required before any real patient data
Not implemented in this demo. Required before go-live:

1. **BAAs**: a Business Associate Agreement with each practice, and BAAs with every subprocessor that touches PHI: the cloud host, the database provider, the **LLM provider** (and only under a BAA-eligible configuration), and the SMS and fax vendors.
2. **Encryption**: at rest (managed DB encryption plus encrypted backups; SQLite is demo-only) and in transit (TLS everywhere, including to the LLM and fax/SMS APIs).
3. **Access logging**: an immutable audit log of who viewed and changed which patient record, separate from the user-facing ActivityLog.
4. **Role-based access**: real authentication (SSO/MFA) replacing the “acting as” switcher; roles such as coordinator, front desk, and read-only surgeon tech; session timeouts.
5. **Minimum necessary**: send only the fields each task needs. The code already does some of this: fax matching sends the AI only name/DOB/PCP for candidates, and the handoff uses initials. Review every prompt in `lib/` before go-live.
6. **No PHI in logs**: PHI fields are marked `/// @phi` in the schema and listed in `lib/phi.ts`. Use `lib/log.ts` (it redacts those keys) and never `console.log` patient objects. AI calls log only task name, model, and token counts; errors log only class and status, because SDK error messages can echo request content.
7. Also needed: data retention and deletion policy, breach-notification procedure, vendor risk reviews, and a security risk assessment.

## Out of scope
EHR integration, real fax/SMS sending, real auth, billing, scheduling, clinical notes or ambient scribing, and any clinical recommendation.
