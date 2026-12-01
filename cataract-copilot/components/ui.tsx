import Link from "next/link";
import { STATUS_STYLE, type Status } from "@/lib/readiness";
import type { ReactNode } from "react";

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{title}</h1>
        {subtitle && <p className="mt-1 text-[15px] text-slate-500">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2 print:hidden">{actions}</div>}
    </div>
  );
}

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-xl border border-slate-200 bg-white shadow-sm ${className}`}>{children}</div>;
}

export function CardHeader({ title, count, right, tone = "slate" }: { title: string; count?: number; right?: ReactNode; tone?: "slate" | "rose" | "amber" }) {
  const tones = { slate: "bg-slate-100 text-slate-700", rose: "bg-rose-100 text-rose-800", amber: "bg-amber-100 text-amber-900" };
  return (
    <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
      <h2 className="flex items-center gap-2 text-[15px] font-semibold text-slate-800">
        {title}
        {count !== undefined && <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${tones[tone]}`}>{count}</span>}
      </h2>
      {right}
    </div>
  );
}

export function StatusDot({ status }: { status: Status }) {
  return <span className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ${STATUS_STYLE[status].dot}`} aria-hidden />;
}

export function StatusChip({ status, label }: { status: Status; label?: string }) {
  const s = STATUS_STYLE[status];
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset ${s.chip}`}>
      <StatusDot status={status} />
      {label ?? s.label}
    </span>
  );
}

export function Progress({ pct, status }: { pct: number; status: Status }) {
  const bar = { green: "bg-emerald-500", blue: "bg-sky-400", yellow: "bg-amber-400", red: "bg-rose-500" }[status];
  return (
    <div className="flex items-center gap-2">
      <div className="h-2 w-24 overflow-hidden rounded-full bg-slate-100">
        <div className={`h-full rounded-full ${bar}`} style={{ width: `${pct}%` }} />
      </div>
      <span className="w-9 text-right text-sm tabular-nums text-slate-600">{pct}%</span>
    </div>
  );
}

export function Badge({ children, tone = "slate" }: { children: ReactNode; tone?: "slate" | "violet" | "teal" | "rose" | "amber" | "sky" | "emerald" }) {
  const t = {
    slate: "bg-slate-100 text-slate-700",
    violet: "bg-violet-50 text-violet-700 ring-1 ring-inset ring-violet-200",
    teal: "bg-teal-50 text-teal-800 ring-1 ring-inset ring-teal-200",
    rose: "bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-200",
    amber: "bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-200",
    sky: "bg-sky-50 text-sky-800 ring-1 ring-inset ring-sky-200",
    emerald: "bg-emerald-50 text-emerald-800 ring-1 ring-inset ring-emerald-200",
  }[tone];
  return <span className={`inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium ${t}`}>{children}</span>;
}

export function LangBadge({ lang }: { lang: string }) {
  return lang === "es" ? <Badge tone="violet">Español</Badge> : null;
}

export function LensBadge({ lensKey }: { lensKey: string }) {
  if (lensKey === "toric") return <Badge tone="sky">Toric</Badge>;
  if (lensKey === "premium") return <Badge tone="amber">Premium</Badge>;
  return <Badge>Monofocal</Badge>;
}

export function PatientLink({ id, children }: { id: string; children: ReactNode }) {
  return (
    <Link href={`/cases/${id}`} className="font-medium text-slate-900 underline-offset-2 hover:text-teal-700 hover:underline">
      {children}
    </Link>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="px-5 py-8 text-center text-sm text-slate-500">{children}</div>;
}

export const EYE = { OD: "Right eye (OD)", OS: "Left eye (OS)" } as Record<string, string>;
