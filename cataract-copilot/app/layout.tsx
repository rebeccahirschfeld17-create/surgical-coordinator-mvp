import type { Metadata } from "next";
import "./globals.css";
import { db } from "@/lib/db";
import { actingAs } from "@/lib/staff";
import { aiEnabled } from "@/lib/ai";
import { ActingAs } from "@/components/client";
import { Nav } from "@/components/nav";

export const metadata: Metadata = { title: "Surgery Coordinator Copilot (demo)" };
export const dynamic = "force-dynamic";

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const [me, staff, approvals, inbox, practice] = await Promise.all([
    actingAs(),
    db.staffMember.findMany({ orderBy: { name: "desc" } }),
    db.message.count({ where: { status: "DRAFT" } }),
    db.inboundDocument.count({ where: { status: { in: ["NEW", "NEEDS_REVIEW"] } } }),
    db.practice.findFirst(),
  ]);
  return (
    <html lang="en">
      <body className="min-h-screen">
        <div className="sticky top-0 z-30 flex items-center justify-center gap-2 bg-amber-300 px-4 py-1.5 text-center text-sm font-semibold text-amber-950 print:static print:border-b print:border-amber-500 print:bg-white">
          <span aria-hidden>⚠</span> DEMO — synthetic data only. Not connected to any EHR. No real messages are sent.
        </div>
        <div className="flex">
          <aside className="sticky top-[32px] flex h-[calc(100vh-32px)] w-64 shrink-0 flex-col bg-slate-900 px-3 py-5 print:hidden">
            <div className="px-3">
              <div className="text-[15px] font-semibold leading-tight text-white">Surgery Coordinator Copilot</div>
              <div className="mt-0.5 text-xs text-slate-400">{practice?.name}</div>
            </div>
            <div className="mt-4 flex-1 overflow-y-auto">
              <Nav counts={{ approvals, inbox }} />
            </div>
            <div className="space-y-3 border-t border-slate-800 px-3 pt-4">
              <ActingAs current={me} staff={staff} />
              <div className="flex items-center gap-2 text-xs text-slate-400">
                <span className={`h-2 w-2 rounded-full ${aiEnabled() ? "bg-emerald-400" : "bg-slate-500"}`} />
                {aiEnabled() ? "AI drafting on" : "AI off — using templates"}
              </div>
            </div>
          </aside>
          <main className="min-w-0 flex-1 px-8 py-7 print:p-0">
            <div className="mx-auto max-w-[1200px]">{children}</div>
          </main>
        </div>
      </body>
    </html>
  );
}
