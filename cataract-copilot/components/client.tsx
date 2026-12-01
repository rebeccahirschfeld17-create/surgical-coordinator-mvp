"use client";
import { useState, useTransition, type ReactNode } from "react";
import { setActingAs } from "@/lib/actions";

export function ActingAs({ current, staff }: { current: string; staff: { name: string; role: string }[] }) {
  const [pending, start] = useTransition();
  return (
    <label className="block">
      <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Acting as</span>
      <select
        className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-800 px-3 py-2 text-sm text-white disabled:opacity-60"
        value={current}
        disabled={pending}
        onChange={(e) => start(() => setActingAs(e.target.value))}
      >
        {staff.map((s) => (
          <option key={s.name} value={s.name}>
            {s.name} — {s.role}
          </option>
        ))}
      </select>
    </label>
  );
}

export function CopyButton({ text, label = "Copy", className = "" }: { text: string; label?: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className={`btn-secondary ${className}`}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
        } catch {
          const ta = document.createElement("textarea");
          ta.value = text;
          document.body.appendChild(ta);
          ta.select();
          document.execCommand("copy");
          ta.remove();
        }
        setCopied(true);
        setTimeout(() => setCopied(false), 1600);
      }}
    >
      {copied ? "✓ Copied" : label}
    </button>
  );
}

/** Runs a (bound) server action with a pending state. */
export function ActionButton({
  action,
  children,
  variant = "secondary",
  className = "",
  confirm,
  title,
}: {
  action: () => Promise<unknown>;
  children: ReactNode;
  variant?: "primary" | "secondary" | "ghost" | "danger";
  className?: string;
  confirm?: string;
  title?: string;
}) {
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      title={title}
      disabled={pending}
      className={`btn-${variant} ${className}`}
      onClick={() => {
        if (confirm && !window.confirm(confirm)) return;
        start(async () => {
          await action();
        });
      }}
    >
      {pending ? "Working…" : children}
    </button>
  );
}

export function PrintButton() {
  return (
    <button type="button" className="btn-primary" onClick={() => window.print()}>
      Print huddle sheet
    </button>
  );
}
