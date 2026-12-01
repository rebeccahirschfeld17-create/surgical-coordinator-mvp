/**
 * Single wrapper for every AI call in the app.
 *
 * - Reads ANTHROPIC_API_KEY. If it's missing (or a call fails), every function
 *   returns null and callers use their deterministic template fallback, so
 *   the demo always works offline.
 * - Never logs prompts or responses (they contain PHI with real data).
 * - All outputs are drafts/suggestions; nothing here sends anything anywhere.
 *
 * HIPAA NOTE: with real patient data, the LLM provider must be under a BAA
 * and requests should carry the minimum necessary fields. See README.
 */
import Anthropic from "@anthropic-ai/sdk";
import { log } from "./log";

const MODEL = process.env.ANTHROPIC_MODEL || "claude-opus-5-5";

let client: Anthropic | null = null;
export function aiEnabled() {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}
function getClient() {
  if (!aiEnabled()) return null;
  client ??= new Anthropic();
  return client;
}

const GUARDRAILS = `You are an administrative assistant for a cataract surgery coordination team at a small ophthalmology practice.
Hard rules:
- You never make clinical decisions: no diagnosis, triage, medical advice, IOL power or lens recommendations.
- You only draft or summarize administrative text. A human staff member reviews everything before it is used.
- Do not invent facts (dates, names, numbers) that are not in the input.`;

export async function aiText(opts: { task: string; prompt: string; maxTokens?: number; system?: string }): Promise<string | null> {
  const c = getClient();
  if (!c) return null;
  try {
    const res = await c.messages.create({
      model: MODEL,
      max_tokens: opts.maxTokens ?? 4000,
      output_config: { effort: "low" },
      system: `${GUARDRAILS}\n\n${opts.system ?? ""}`.trim(),
      messages: [{ role: "user", content: opts.prompt }],
    });
    if (res.stop_reason === "refusal") {
      log.warn("ai.refusal", { task: opts.task });
      return null;
    }
    const text = res.content
      .filter((b): b is Anthropic.TextBlock => b.type === "text")
      .map((b) => b.text)
      .join("")
      .trim();
    log.info("ai.ok", { task: opts.task, model: res.model, in: res.usage.input_tokens, out: res.usage.output_tokens });
    return text || null;
  } catch (err) {
    log.error(`ai.fail ${opts.task}`, err);
    return null;
  }
}

/** Ask for JSON; returns parsed object or null (caller falls back). */
export async function aiJSON<T>(opts: { task: string; prompt: string; maxTokens?: number; system?: string }): Promise<T | null> {
  const text = await aiText({
    ...opts,
    system: `${opts.system ?? ""}\nRespond with a single JSON object only — no prose, no code fences.`,
  });
  if (!text) return null;
  try {
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    return JSON.parse(text.slice(start, end + 1)) as T;
  } catch {
    log.warn("ai.badjson", { task: opts.task });
    return null;
  }
}
