/**
 * Date helpers. Surgery dates are stored as UTC midnight of the calendar day,
 * and "today" is the server's local calendar day expressed the same way, so
 * day differences are exact integers regardless of time zone.
 */
const DAY = 86_400_000;

export function dayUTC(y: number, m: number, d: number) {
  return new Date(Date.UTC(y, m, d));
}

export function today(): Date {
  const n = new Date();
  return dayUTC(n.getFullYear(), n.getMonth(), n.getDate());
}

export function addDays(d: Date, n: number) {
  return new Date(d.getTime() + n * DAY);
}

export function daysBetween(from: Date, to: Date) {
  return Math.round((to.getTime() - from.getTime()) / DAY);
}

export function daysUntil(d: Date) {
  return daysBetween(today(), d);
}

/** Parse "2026-12-04" or "12/04/2026" into a UTC-midnight Date. */
export function parseDay(s: string): Date | null {
  s = s.trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return dayUTC(+m[1], +m[2] - 1, +m[3]);
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) return dayUTC(+m[3], +m[1] - 1, +m[2]);
  return null;
}

export function isoDay(d: Date) {
  return d.toISOString().slice(0, 10);
}

export function fmtDay(d: Date, opts: Intl.DateTimeFormatOptions = {}) {
  return d.toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric", ...opts });
}

export function fmtDayEs(d: Date) {
  return d.toLocaleDateString("es-US", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric" });
}

export function fmtDateTime(d: Date) {
  return d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

export function fmtTime(hhmm: string) {
  const [h, m] = hhmm.split(":").map(Number);
  const ampm = h >= 12 ? "PM" : "AM";
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${ampm}`;
}

export function ageOn(dob: string, on: Date) {
  const b = parseDay(dob);
  if (!b) return 0;
  let a = on.getUTCFullYear() - b.getUTCFullYear();
  if (on.getUTCMonth() < b.getUTCMonth() || (on.getUTCMonth() === b.getUTCMonth() && on.getUTCDate() < b.getUTCDate())) a--;
  return a;
}

export function relDays(n: number) {
  if (n === 0) return "today";
  if (n === 1) return "tomorrow";
  if (n === -1) return "yesterday";
  return n > 0 ? `in ${n} days` : `${-n} days ago`;
}
