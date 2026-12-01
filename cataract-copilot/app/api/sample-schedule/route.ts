import { sampleCsv } from "@/lib/schedule";

export const dynamic = "force-dynamic";

export function GET() {
  return new Response(sampleCsv(), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="surgery-schedule-export.csv"' },
  });
}
