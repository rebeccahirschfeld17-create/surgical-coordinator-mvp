"use server";
/** Server actions for Protocol Q&A, schedule upload, and the handoff summary. */
import { revalidatePath } from "next/cache";
import { answer, type Answer } from "./protocols";
import { applySchedule, parseSchedule, type ImportPreview } from "./schedule";
import { actingAs } from "./staff";
import { db } from "./db";
import { buildHandoff } from "./handoff";

export async function askProtocol(question: string): Promise<Answer> {
  return answer(question.slice(0, 500));
}

export async function previewSchedule(csv: string): Promise<ImportPreview> {
  return parseSchedule(csv);
}

export async function importSchedule(csv: string) {
  const who = await actingAs();
  const preview = await parseSchedule(csv);
  if (preview.errors.length) return { ok: false as const, errors: preview.errors };
  const result = await applySchedule(preview, who);
  revalidatePath("/", "layout");
  return { ok: true as const, ...result };
}

export async function generateHandoff(useAI: boolean) {
  const who = await actingAs();
  const text = await buildHandoff(who, useAI);
  await db.activityLog.create({ data: { actor: who, action: "handoff.generated", detail: "End-of-day handoff generated" } });
  return text;
}
