/**
 * PHI field registry. Mirrors the `/// @phi` annotations in prisma/schema.prisma.
 * Anything listed here must never be written to logs, error messages, or
 * analytics. lib/log.ts uses this list to redact.
 */
export const PHI_FIELDS = new Set([
  "mrn",
  "firstName",
  "lastName",
  "dob",
  "phone",
  "pcpName",
  "pcpFax",
  "rideHomeName",
  "recipient",
  "recipientName",
  "body",
  "text",
  "raw",
  "summary",
]);

/** Initials-only label ("M.R.") for places where a full name isn't necessary. */
export function initials(p: { firstName: string; lastName: string }) {
  return `${p.firstName[0]}.${p.lastName[0]}.`;
}

export function fullName(p: { firstName: string; lastName: string }) {
  return `${p.firstName} ${p.lastName}`;
}

/** Deep-redact PHI keys from an object (for logging). */
export function redact(value: unknown, depth = 0): unknown {
  if (depth > 6 || value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    out[k] = PHI_FIELDS.has(k) ? "[REDACTED]" : redact(v, depth + 1);
  }
  return out;
}
