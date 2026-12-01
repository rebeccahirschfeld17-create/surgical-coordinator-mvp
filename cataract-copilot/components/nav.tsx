"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS: { href: string; label: string; countKey?: "approvals" | "inbox"; section?: string }[] = [
  { href: "/today", label: "Today", section: "Daily" },
  { href: "/cases", label: "Case board" },
  { href: "/approvals", label: "Approvals", countKey: "approvals" },
  { href: "/inbox", label: "Document inbox", countKey: "inbox" },
  { href: "/huddle", label: "Night-before huddle" },
  { href: "/handoff", label: "End-of-day handoff" },
  { href: "/lenses", label: "Lens order list", section: "Tools" },
  { href: "/protocols", label: "Protocol Q&A" },
  { href: "/upload", label: "Schedule upload" },
];

export function Nav({ counts }: { counts: { approvals: number; inbox: number } }) {
  const path = usePathname();
  return (
    <nav className="space-y-0.5">
      {LINKS.map((l) => {
        const active = path === l.href || path.startsWith(l.href + "/");
        const c = l.countKey ? counts[l.countKey] : 0;
        return (
          <div key={l.href}>
            {l.section && <div className="mb-1 mt-5 px-3 text-[11px] font-semibold uppercase tracking-wider text-slate-500">{l.section}</div>}
            <Link
              href={l.href}
              className={`flex min-h-[44px] items-center justify-between rounded-lg px-3 text-[15px] transition ${
                active ? "bg-slate-800 font-semibold text-white" : "text-slate-300 hover:bg-slate-800/60 hover:text-white"
              }`}
            >
              {l.label}
              {c > 0 && <span className="rounded-full bg-teal-500 px-2 py-0.5 text-xs font-bold text-white">{c}</span>}
            </Link>
          </div>
        );
      })}
    </nav>
  );
}
